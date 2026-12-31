import { applyEdits, joinInitials } from '../lines.mjs';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { client } from '../signspeak.mjs';
import { createApp } from '../server.mjs';
import { spawnSync } from 'node:child_process';
import { toMp4 } from '../convert.mjs';
import { cut, place } from '../public/add.js';
import { clock, highlight, search, stem } from '../public/search.js';

// Made-up lines, only for the tests.
const library = {
  videos: [
    { id: 'a', title: 'A', src: '', segments: [
      { id: 'seg_1', start: 1, end: 3, text: 'Wash your hands before cooking.' },
      { id: 'seg_2', start: 3, end: 6, text: 'Cook chicken to a safe temperature.' },
    ] },
    { id: 'b', title: 'B', src: '', segments: [{ id: 'seg_3', start: 0, end: 2, text: "Don't rinse raw chicken." }] },
  ],
};

const listen = (server) => new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${server.address().port}`)));
let fake, app, noKey, url, noKeyUrl;
let seen = [];
let reply = null;

before(async () => {
  fake = createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    seen.push({ method: req.method, path: req.url, headers: req.headers, body: body && JSON.parse(body) });
    const [status, data] = reply ?? (req.url === '/feedback' ? [201, {}]
      : req.method === 'POST' ? [202, { id: 'slrtx_1', status: 'queued' }]
        : [200, { id: 'slrtx_1', status: 'completed', text: 'chicken temperature' }]);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  });
  const base = await listen(fake);
  app = createApp({ api: client({ key: 'test-key', base }), library, clipsPerDay: 3, correctionsPerDay: 2 });
  noKey = createApp({ api: null, library });
  url = await listen(app);
  noKeyUrl = await listen(noKey);
});
after(() => [fake, app, noKey].forEach((s) => s.close()));

const clip = (at = url, type = 'video/webm', body = 'x') => fetch(`${at}/api/clips`, { method: 'POST', headers: { 'Content-Type': type }, body });
const fix = (body, at = url) => fetch(`${at}/api/feedback`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

test('search finds word forms and ranks full matches first', () => {
  assert.equal(stem('cooking'), stem('cooked'));
  assert.equal(stem('stopped'), stem('stop'));
  assert.equal(stem('temperatures'), stem('temperature'));
  assert.equal(stem('bacteria'), 'bacteria');
  const hits = search(library.videos, 'How do I cook chicken?');
  assert.equal(hits[0].segment.id, 'seg_2');
  assert.equal(hits.length, 2); // a line that never names chicken is not an answer about chicken
  assert.deepEqual(search(library.videos, 'dont').map((h) => h.segment.id), ['seg_3']);
  assert.deepEqual(search(library.videos, '  ?! '), []);
  assert.deepEqual(search(library.videos, 'zebra'), []);
});

test('highlight keeps the text exactly and marks the match', () => {
  const text = 'Cook <b>chicken</b> now.';
  const parts = highlight(text, 'chickens');
  assert.equal(parts.map((p) => p.text).join(''), text);
  assert.deepEqual(parts.filter((p) => p.hit).map((p) => p.text), ['chicken']);
  assert.equal(clock(125.9), '2:05');
});

test('a signed clip goes to IRIS 5 and comes back as text', async () => {
  seen = [];
  const res = await clip(url, 'video/webm;codecs=vp8', 'hello');
  assert.equal(res.status, 202);
  assert.deepEqual(seen[0].body, { model: 'iris.5.glance', input: { data: Buffer.from('hello').toString('base64'), mime_type: 'video/webm' } });
  assert.equal(seen[0].headers.authorization, 'Bearer test-key');
  assert.ok(seen[0].headers['idempotency-key']);
  const done = await (await fetch(`${url}/api/clips/slrtx_1`)).json();
  assert.equal(done.text, 'chicken temperature');
  assert.equal((await fetch(`${url}/api/clips/slrtx_other`)).status, 404);
});

test('bad clips are refused before the API is called', async () => {
  seen = [];
  assert.equal((await clip(url, 'text/plain')).status, 415);
  assert.equal((await clip(url, 'video/webm', '')).status, 400);
  assert.equal((await clip(url, 'video/webm', Buffer.alloc(6 * 1024 * 1024))).status, 413);
  assert.equal(seen.length, 0);
});

test('a problem with our key is hidden from the visitor', async () => {
  reply = [402, { error: { code: 'insufficient_credits', message: 'Your account has no credits' } }];
  const res = await clip();
  reply = null;
  assert.equal(res.status, 502);
  assert.doesNotMatch(await res.text(), /account has no credits/);
});

test('clips stop at the daily limit', async () => {
  assert.equal((await clip()).status, 202);
  assert.equal((await clip()).status, 429);
});

test('corrections only reach known lines, and have a limit', async () => {
  seen = [];
  assert.equal((await fix({ segment_id: 'seg_x', correction: 'hi' })).status, 404);
  assert.equal((await fix({ segment_id: 'seg_1', correction: ' ' })).status, 400);
  assert.equal((await fix({ segment_id: 'seg_1', correction: 'x'.repeat(501) })).status, 400);
  assert.equal((await fix('not json')).status, 400);
  assert.equal((await fix('null')).status, 404);
  assert.equal(seen.length, 0);
  assert.equal((await fix({ segment_id: 'seg_1', correction: 'Wash hands first.' })).status, 201);
  assert.deepEqual(seen[0].body, { segment_id: 'seg_1', rating: 'bad', correction: 'Wash hands first.' });
  assert.equal((await fix({ segment_id: 'seg_1', correction: 'b' })).status, 201);
  assert.equal((await fix({ segment_id: 'seg_1', correction: 'c' })).status, 429);
});

test('without a key, search still works and signing says why it is off', async () => {
  const body = await (await fetch(`${noKeyUrl}/api/library`)).json();
  assert.equal(body.signing, false);
  assert.equal(body.videos.length, 2);
  assert.equal((await clip(noKeyUrl)).status, 503);
});

test('only public files are served', async () => {
  assert.equal((await fetch(`${url}/`)).status, 200);
  for (const path of ['/..%2fserver.mjs', '/..%5cserver.mjs', '/%2e%2e/.env', '/data/library.json', '/nope', '/%']) {
    assert.ok([400, 404].includes((await fetch(url + path)).status), path);
  }
});

test('a video can be read in parts, so the page can jump inside it', async () => {
  const part = await fetch(`${url}/icon.svg`, { headers: { Range: 'bytes=0-3' } });
  assert.equal(part.status, 206);
  assert.equal(await part.text(), '<svg');
  assert.equal((await fetch(`${url}/icon.svg`, { headers: { Range: 'bytes=999999-' } })).status, 416);
});

test('one visitor, or too many seconds of video, cannot use up the credit', async () => {
  let id = 0;
  const api = { translate: async () => ({ id: `j${(id += 1)}`, status: 'queued' }), translation: async (job) => ({ id: job, status: 'completed', text: 'x', usage: { input_seconds: 50 } }) };
  const server = createApp({ api, library, clipsPerVisitor: 2, secondsPerDay: 90 });
  const at = await listen(server);
  const from = (ip) => fetch(`${at}/api/clips`, { method: 'POST', headers: { 'Content-Type': 'video/webm', 'X-Forwarded-For': ip }, body: 'x' });
  assert.equal((await from('1.1.1.1')).status, 202);
  assert.equal((await from('9.9.9.9, 1.1.1.1')).status, 202); // a faked first address changes nothing
  assert.equal((await from('8.8.8.8, 1.1.1.1')).status, 429);
  assert.equal((await from('2.2.2.2')).status, 202);
  await fetch(`${at}/api/clips/j1`);
  await fetch(`${at}/api/clips/j1`); // asking twice counts once
  assert.equal((await from('3.3.3.3')).status, 202);
  await fetch(`${at}/api/clips/j2`);
  assert.equal((await from('4.4.4.4')).status, 429);
  server.close();
});

test('"E. coli" stays one line', () => {
  const lines = joinInitials([
    { id: 'a', start: 0, end: 1, text: 'There are many types of E.' },
    { id: 'b', start: 1, end: 2, text: 'coli, and some can make people very sick.' },
    { id: 'c', start: 3, end: 4, text: 'Wash your hands.' },
  ]);
  assert.deepEqual(lines, [
    { id: 'b', start: 0, end: 2, text: 'There are many types of E. coli, and some can make people very sick.' },
    { id: 'c', start: 3, end: 4, text: 'Wash your hands.' },
  ]);
});

test('a question about chicken is never answered with the beef temperature', async () => {
  const { readFile } = await import('node:fs/promises');
  const read = async (name) => JSON.parse(await readFile(new URL(`../data/${name}.json`, import.meta.url), 'utf8'));
  const { videos } = applyEdits(await read('library'), await read('edits'));
  for (const question of ['How long should I cook chicken?', 'Temperature for chicken', 'How hot should turkey be?']) {
    const hits = search(videos, question);
    assert.ok(!hits.some((h) => /ground beef/.test(h.segment.text)), question);
    assert.ok(!hits[0]?.exact, question);
  }
  assert.ok(search(videos, 'How hot should ground beef be?')[0].exact);
  assert.match(search(videos, 'How long can food be left out?')[0].segment.text, /within 2 hours/);
});

test('the page is told where a line was left out', () => {
  const library = { videos: [{ id: 'v', segments: [{ id: 'a', start: 1, end: 2, text: 'x' }, { id: 'b', start: 2, end: 3, text: 'y' }] }] };
  const [video] = applyEdits(library, { hide: { b: 'wrong' }, text: {} }).videos;
  assert.deepEqual(video.gaps, [{ start: 2, end: 3 }]);
  assert.equal(video.segments.length, 1);
});

test('an added video goes to Gaze one at a time, and its seconds are counted', async () => {
  const server = createApp({ api: client({ key: 'k', base: `http://127.0.0.1:${fake.address().port}` }), library, videosPerVisitor: 9, videoSecondsPerDay: 100, convert: async (bytes) => bytes });
  const at = await listen(server);
  const add = (type = 'video/webm', body = 'part') => fetch(`${at}/api/videos`, { method: 'POST', headers: { 'Content-Type': type }, body });
  try {
    seen = [];
    assert.equal((await add('image/png')).status, 415);
    assert.equal((await add('video/webm', '')).status, 400);
    assert.equal((await add('video/webm', Buffer.alloc(13 * 1024 * 1024))).status, 413);
    assert.equal(seen.length, 0);
    const room = async () => (await fetch(`${at}/api/videos/room`)).status;
    assert.equal(await room(), 200);
    assert.equal(await room(), 200); // asking takes no turn
    assert.equal((await add()).status, 202);
    assert.equal(seen[0].body.model, 'iris.5.gaze');
    reply = [200, { id: 'slrtx_1', status: 'processing' }];
    assert.equal((await add()).status, 429); // the first one is still being read
    reply = [200, { id: 'slrtx_1', status: 'completed', text: 'Hi', usage: { input_seconds: 60 }, segments: [{ id: 'secret', start: 1, end: 2, text: 'Hi' }] }];
    const done = await (await fetch(`${at}/api/clips/slrtx_1`)).json();
    assert.deepEqual(done.segments, [{ start: 1, end: 2, text: 'Hi' }]);
    reply = null;
    assert.equal((await add()).status, 202); // 60 of 100 seconds used
    reply = [200, { id: 'slrtx_1', status: 'completed', usage: { input_seconds: 60 } }];
    assert.equal((await add()).status, 429); // nobody asked for the second one, but it still counts
    assert.equal(await room(), 429);
    reply = [402, { error: { code: 'x', message: 'y' } }];
  } finally {
    reply = null;
    server.close();
  }
});

test('only the marked part is cut out, and the lines keep their place in the video', () => {
  assert.deepEqual(cut({ x: 0, y: 0, w: 1, h: 1 }, 1920, 1080), { x: 0, y: 0, w: 1920, h: 1080, outW: 640, outH: 360 });
  assert.deepEqual(cut({ x: 0.75, y: 0.5, w: 0.25, h: 0.5 }, 800, 400), { x: 600, y: 200, w: 200, h: 200, outW: 400, outH: 400 });
  assert.deepEqual(place([{ start: 1, end: 2, text: ' Hi ' }, { start: 2, end: 3, text: ' ' }], 30, 'm'), [{ id: 'm-0', start: 31, end: 32, text: 'Hi' }]);
});

test('a browser recording becomes an H.264 MP4 with a length, and rubbish is refused', async () => {
  const run = (cmd, args, input) => spawnSync(cmd, args, { input, maxBuffer: 1e8 }).stdout;
  const webm = run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x314:r=20:d=2', '-c:v', 'libvpx', '-f', 'webm', 'pipe:1']);
  const mp4 = await toMp4(webm, 'video/webm');
  assert.equal(mp4.subarray(4, 8).toString(), 'ftyp');
  assert.ok(mp4.includes('avc1') && mp4.indexOf('moov') < mp4.indexOf('mdat'));
  await assert.rejects(toMp4(Buffer.from('not a video'), 'video/webm'));
});
