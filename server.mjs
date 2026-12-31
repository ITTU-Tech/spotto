// Serves the page and keeps the Sign-Speak key on the server.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { toMp4 } from './convert.mjs';
import { applyEdits, joinInitials } from './lines.mjs';
import { ApiError, client } from './signspeak.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.bin': 'application/octet-stream',
  '.woff2': 'font/woff2',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
};
const MAX_CLIP = 5 * 1024 * 1024; // 15 seconds from the page is about 3 MB
const MAX_VIDEO = 12 * 1024 * 1024; // 60 seconds of the marked part is about 9 MB
const MAX_PART = 8 * 1024 * 1024; // Cloud Run refuses answers over 32 MB, so videos go out in parts

export async function loadLibrary(path = join(ROOT, 'data', 'library.json')) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { videos: [] };
    throw error;
  }
}

async function readBody(req, limit) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    // Read past a slightly large body without keeping it, so the visitor gets an answer and not a dropped connection.
    if (size <= limit) parts.push(part);
    else if (size > limit * 4) break;
  }
  if (size > limit) throw new ApiError(413, 'too_large', 'That is too large. Send a shorter part.');
  return Buffer.concat(parts);
}

// Browsers can only jump inside a video when the server answers range requests.
async function sendFile(req, res, file) {
  const info = await stat(file);
  if (!info.isFile()) throw new ApiError(404, 'not_found', 'Not found.');
  const headers = { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' };
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
  let start = 0;
  let end = info.size - 1;
  if (range) {
    start = Number(range[1]);
    if (range[2]) end = Math.min(end, Number(range[2]));
    end = Math.min(end, start + MAX_PART - 1);
    if (start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${info.size}` });
      return res.end();
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
  }
  res.writeHead(range ? 206 : 200, { ...headers, 'Content-Length': info.size ? end - start + 1 : 0 });
  if (req.method === 'HEAD' || !info.size) return res.end();
  const stream = createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  return stream.pipe(res);
}

export function createApp({ api, library, clipsPerDay = 40, clipsPerVisitor = 10, secondsPerDay = 900, correctionsPerDay = 60, videosPerDay = 10, videosPerVisitor = 3, videoSecondsPerDay = 600, convert = toMp4 }) {
  const clips = new Map(); // job id → its seconds are counted
  let reading = null; // the added video that IRIS 5 is reading now
  const segments = new Set(library.videos.flatMap((v) => v.segments.map((s) => s.id)));
  // The key is paid for, so a public page gets a daily ceiling.
  const used = { day: '', clips: 0, corrections: 0, seconds: 0, visitors: new Map(), videos: 0, videoSeconds: 0, adders: new Map() };
  const newDay = () => {
    const day = new Date().toISOString().slice(0, 10);
    if (used.day !== day) Object.assign(used, { day, clips: 0, corrections: 0, seconds: 0, visitors: new Map(), videos: 0, videoSeconds: 0, adders: new Map() });
  };
  const spend = (kind, limit, visitor) => {
    newDay();
    const mine = used.visitors.get(visitor) ?? 0;
    if (used[kind] >= limit || used.seconds >= secondsPerDay || mine >= clipsPerVisitor) {
      throw new ApiError(429, 'daily_limit', 'The daily limit of this demo is used up. Typing a search still works.');
    }
    used[kind] += 1;
    used.visitors.set(visitor, mine + 1);
  };
  const over = (job) => ['completed', 'failed', 'canceled'].includes(job.status);
  // Added videos cost more, so they have their own limits. One is read at a time, and its seconds
  // are counted before the next one starts, also when the visitor left.
  const settle = (job) => {
    if (reading?.id !== job.id || !over(job)) return;
    newDay();
    used.videoSeconds += job.usage?.input_seconds ?? 60;
    reading = null;
  };
  const roomForVideo = async (visitor, take = true) => {
    if (reading?.id && !reading.checking) {
      reading.checking = true;
      const job = await api.translation(reading.id).catch(() => null);
      if (reading) reading.checking = false;
      if (job) settle(job);
    }
    if (reading && Date.now() - reading.since < 10 * 60_000) {
      throw new ApiError(429, 'busy', 'Another video is being read. Try again in a minute.');
    }
    newDay();
    const mine = used.adders.get(visitor) ?? 0;
    if (used.videos >= videosPerDay || used.videoSeconds >= videoSecondsPerDay || mine >= videosPerVisitor) {
      throw new ApiError(429, 'daily_limit', 'No more videos can be added today. The videos in the library still work.');
    }
    if (!take) return;
    reading = { id: null, since: Date.now() };
    used.videos += 1;
    used.adders.set(visitor, mine + 1);
  };
  const needApi = () => {
    if (!api) throw new ApiError(503, 'no_key', 'Signing is switched off here because no Sign-Speak key is set. Typing a search still works.');
    return api;
  };

  // Cloud Run adds the real address at the end of this header. Earlier entries can be faked.
  const who = (req) => String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim() || req.socket.remoteAddress;

  async function route(req, url) {
    const { pathname } = url;
    if (req.method === 'GET' && pathname === '/api/library') return [200, { ...library, signing: Boolean(api) }];

    if (req.method === 'POST' && pathname === '/api/clips') {
      const mime = String(req.headers['content-type'] ?? '').split(';')[0];
      if (!['video/webm', 'video/mp4', 'video/quicktime'].includes(mime)) {
        throw new ApiError(415, 'not_video', 'Send a WebM, MP4 or MOV video.');
      }
      needApi();
      const body = await readBody(req, MAX_CLIP);
      if (!body.length) throw new ApiError(400, 'empty', 'The recording is empty. Try again.');
      spend('clips', clipsPerDay, who(req));
      const job = await api.translate({ data: body.toString('base64'), mime_type: mime });
      clips.set(job.id, false);
      return [202, { id: job.id, status: job.status }];
    }

    // The page asks this first, so nobody waits a minute and then hears that the day is full.
    if (req.method === 'GET' && pathname === '/api/videos/room') {
      needApi();
      await roomForVideo(who(req), false);
      return [200, { ok: true }];
    }

    if (req.method === 'POST' && pathname === '/api/videos') {
      const mime = String(req.headers['content-type'] ?? '').split(';')[0];
      if (!['video/webm', 'video/mp4'].includes(mime)) throw new ApiError(415, 'not_video', 'Send a WebM or MP4 video.');
      needApi();
      const body = await readBody(req, MAX_VIDEO);
      if (!body.length) throw new ApiError(400, 'empty', 'The video part is empty. Try again.');
      await roomForVideo(who(req));
      try {
        const video = await convert(body, mime).catch((error) => {
          console.error('ffmpeg:', error.message.slice(0, 300));
          throw new ApiError(422, 'bad_video', 'This recording could not be read. Try again, or use another browser.');
        });
        const job = await api.translate({ data: video.toString('base64'), mime_type: 'video/mp4' }, { model: 'iris.5.gaze' });
        reading.id = job.id;
        clips.set(job.id, true); // counted by settle, not as a question
        return [202, { id: job.id, status: job.status }];
      } catch (error) {
        reading = null;
        throw error;
      }
    }

    const clip = pathname.match(/^\/api\/clips\/([\w-]+)$/);
    if (req.method === 'GET' && clip) {
      if (!clips.has(clip[1])) throw new ApiError(404, 'not_found', 'That recording is not known here.');
      const job = await needApi().translation(clip[1]);
      if (job.usage && !clips.get(job.id)) {
        clips.set(job.id, true);
        newDay();
        used.seconds += job.usage.input_seconds ?? 0;
      }
      settle(job);
      const lines = job.status === 'completed' && Array.isArray(job.segments) ? joinInitials(job.segments) : [];
      return [200, { id: job.id, status: job.status, segments: lines.map(({ start, end, text }) => ({ start, end, text })), text: job.text ?? null, error: job.error?.message ?? null }];
    }

    if (req.method === 'POST' && pathname === '/api/feedback') {
      needApi();
      let body;
      try {
        body = JSON.parse((await readBody(req, 4096)).toString('utf8'));
      } catch (error) {
        if (error instanceof ApiError) throw error;
        throw new ApiError(400, 'bad_json', 'The request could not be read.');
      }
      if (!segments.has(body?.segment_id)) throw new ApiError(404, 'not_found', 'That line is not in the library.');
      const correction = typeof body.correction === 'string' ? body.correction.trim() : '';
      if (!correction || correction.length > 500) {
        throw new ApiError(400, 'bad_correction', 'Write the corrected line, up to 500 characters.');
      }
      spend('corrections', correctionsPerDay, who(req));
      await api.feedback(body.segment_id, 'bad', correction);
      return [201, { ok: true }];
    }
    if (pathname.startsWith('/api/')) throw new ApiError(404, 'not_found', 'Not found.');
    return null;
  }

  return createServer(async (req, res) => {
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': TYPES['.json'], 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; media-src 'self' blob:; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    try {
      const url = new URL(req.url, 'http://local');
      const answer = await route(req, url);
      if (answer) return json(...answer);
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(405, { error: { code: 'method', message: 'Not allowed.' } });
      const base = join(ROOT, 'public') + sep;
      const file = normalize(join(base, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
      if (!file.startsWith(base)) return json(404, { error: { code: 'not_found', message: 'Not found.' } });
      return await sendFile(req, res, file);
    } catch (error) {
      if (error instanceof URIError) return json(400, { error: { code: 'bad_path', message: 'Not found.' } });
      if (['ENOENT', 'EISDIR'].includes(error.code)) return json(404, { error: { code: 'not_found', message: 'Not found.' } });
      if (error instanceof ApiError) {
        // A problem with our own key is our fault, not the visitor's.
        const ours = [401, 402, 403].includes(error.status);
        if (ours) console.error('Sign-Speak refused the key:', error.status, error.code);
        return json(ours ? 502 : error.status, {
          error: { code: error.code, message: ours ? 'Sign-Speak is not available right now. Typing a search still works.' : error.message },
        });
      }
      console.error(error);
      return json(502, { error: { code: 'upstream', message: 'Sign-Speak did not answer. Try again in a moment.' } });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const key = process.env.SIGN_SPEAK_API_KEY;
  const api = key ? client({ key, base: process.env.SIGN_SPEAK_BASE }) : null;
  const port = Number(process.env.PORT ?? 8080);
  const edits = JSON.parse(await readFile(join(ROOT, 'data', 'edits.json'), 'utf8'));
  createApp({ api, library: applyEdits(await loadLibrary(), edits) }).listen(port, () => {
    console.log(`http://localhost:${port}  signing: ${api ? 'on' : 'off (no SIGN_SPEAK_API_KEY)'}`);
  });
}
