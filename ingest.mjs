// Translates the videos in data/sources.json with IRIS 5 and saves the timed lines.
//   node --env-file=.env ingest.mjs            every video that is not in the library yet
//   node --env-file=.env ingest.mjs usda-ecoli only this one (again, if it is already there)
import { readFile, writeFile } from 'node:fs/promises';
import { client } from './signspeak.mjs';
import { loadLibrary } from './server.mjs';
import { joinInitials } from './lines.mjs';

const at = (name) => new URL(`./data/${name}`, import.meta.url);
const key = process.env.SIGN_SPEAK_API_KEY;
if (!key) throw new Error('Set SIGN_SPEAK_API_KEY first.');
const api = client({ key, base: process.env.SIGN_SPEAK_BASE });

const only = process.argv.slice(2);
const sources = JSON.parse(await readFile(at('sources.json'), 'utf8'));
const library = await loadLibrary();
const todo = sources.filter((s) => (only.length ? only.includes(s.id) : !library.videos.some((v) => v.id === s.id)));
if (!todo.length) console.log('Nothing to do.');

for (const source of todo) {
  const started = Date.now();
  const model = source.model ?? 'iris.5.gaze'; // the docs call Gaze the most accurate on long-form video
  // Sign-Speak fetches the original, which is the same file as our copy, so the times fit.
  // Without a link, the local file is sent (the API takes up to 100 MB this way).
  const input = source.original
    ? { url: source.original }
    : { data: (await readFile(new URL(`./public${source.src}`, import.meta.url))).toString('base64'), mime_type: 'video/webm' };
  let job = await api.translate(input, { model });
  console.log(source.id, job.id, job.status);
  while (!['completed', 'failed', 'canceled'].includes(job.status)) {
    if (Date.now() - started > 15 * 60_000) throw new Error(`${source.id}: no result after 15 minutes (job ${job.id})`);
    await new Promise((done) => setTimeout(done, 5000));
    job = await api.translation(job.id);
  }
  if (job.status !== 'completed') {
    console.error(source.id, job.status, job.error?.code, job.error?.message);
    process.exitCode = 1;
    continue;
  }
  const video = {
    ...source,
    model: job.model,
    job: job.id,
    confidence: job.confidence ?? null,
    translatedAt: new Date().toISOString(),
    segments: joinInitials(job.segments),
  };
  library.videos = [...library.videos.filter((v) => v.id !== source.id), video].sort(
    (a, b) => sources.findIndex((s) => s.id === a.id) - sources.findIndex((s) => s.id === b.id),
  );
  await writeFile(at('library.json'), JSON.stringify(library, null, 2) + '\n');
  console.log(source.id, `${video.segments.length} lines in ${Math.round((Date.now() - started) / 1000)} s, usage`, job.usage);
}
