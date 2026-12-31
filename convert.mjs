// Browsers record WebM, and IRIS 5 Gaze only takes H.264 MP4. This makes one from the other with ffmpeg.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const FORMATS = { 'video/webm': 'matroska', 'video/mp4': 'mov' };

export async function toMp4(bytes, mime, most = 61) {
  const folder = await mkdtemp(join(tmpdir(), 'spotto-'));
  const [from, to] = [join(folder, 'in'), join(folder, 'out.mp4')];
  try {
    await writeFile(from, bytes);
    // The file comes from a stranger: only the expected format, only this file, a size limit and a time limit.
    await run('ffmpeg', ['-nostdin', '-v', 'error', '-max_pixels', '2100000', '-protocol_whitelist', 'file', '-f', FORMATS[mime], '-i', from,
      '-map', '0:v:0', '-t', String(most), '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', to], { timeout: 60_000, killSignal: 'SIGKILL' });
    return await readFile(to);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
