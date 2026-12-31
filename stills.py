"""Makes one small picture per line: the signer in the middle of that moment. Run after ingest.mjs (needs ffmpeg)."""
import json, pathlib, subprocess
from concurrent.futures import ThreadPoolExecutor
here = pathlib.Path(__file__).parent
jobs = []
for v in json.loads((here / 'data/library.json').read_text(encoding='utf8'))['videos']:
    source = here / 'public/videos' / (v['id'] + pathlib.Path(v['src']).suffix)
    for s in v['segments']:
        jobs.append((source, s['start'] + min(1.6, (s['end'] - s['start']) / 2), here / f"public/stills/{s['id']}.webp"))
def make(job):
    source, at, out = job
    # The square around the middle: the signer, without the caption strip.
    subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-y', '-ss', f'{at:.2f}', '-i', str(source), '-frames:v', '1',
                    '-vf', "crop=ih*.8:ih*.8:(iw-ih*.8)/2:0,scale=192:192", '-q:v', '70', str(out)], check=True)
with ThreadPoolExecutor(3) as pool:
    list(pool.map(make, [j for j in jobs if not j[2].exists()]))
print(len(jobs), 'stills')
