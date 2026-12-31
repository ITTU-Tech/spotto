import { setupAdd } from './add.js';
import { clock, highlight, search, isUrgent } from './search.js';
import { loadSkeleton, skeletonView } from './skeleton.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
const RECORD_SECONDS = 15;
let videos = [];
let query = '';
let hits = [];
let current = null; // the video that is loaded
let rate = 1;
let all = false; // the full text is open, not only the matches
let marker = null; // the line that is signed now, in the list
let handsOn = 0; // when the visitor last scrolled the list

async function ask(path, options) {
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw new Error('No connection. Check your internet and try again.');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error?.message ?? 'Something went wrong. Try again.');
  return body;
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function marked(text) {
  return highlight(text, query).map((part) => (part.hit ? el('mark', { textContent: part.text }) : part.text));
}

function load(next) {
  if (current?.id === next.id) return;
  current = next;
  video.poster = next.pictures?.[next.id] ?? `stills/${next.id}.webp`;
  video.src = next.src;
  $('sound').hidden = !next.sound;
  video.playbackRate = rate;
  $('line').textContent = '';
  $('copy').hidden = Boolean(next.mine); // a link would not work for others
  if (next.mine) $('about').textContent = `Your video, read from ${clock(next.read[0])} to ${clock(next.read[1])}. It is only in this browser.`;
  else $('about').replaceChildren(
    /[.?!]$/.test(next.title) ? `${next.title} ` : `${next.title}. `,
    el('a', { href: next.page, target: '_blank', rel: 'noopener', textContent: next.credit }),
    `. ${next.licence}.`,
  );
  drawMarks();
  $('open3d').hidden = Boolean(next.mine); // the lines are measured beforehand, so only for our own videos
  if (depth) next.mine ? show3d(false) : show3d(true);
}

/* The 3D view beside the video. It is loaded only when someone asks for it. */
let depth = false;
let stage = null;
const skeletons = new Map();
async function show3d(open) {
  depth = open;
  document.body.classList.toggle('depth', open);
  $('depth').hidden = !open;
  $('open3d').setAttribute('aria-pressed', String(open));
  $('open3d').querySelector('span').textContent = open ? 'Close 3D' : '3D view';
  if (!open) return stage?.hide();
  stage ??= skeletonView($('skeleton'), () => video.currentTime);
  stage.show(null);
  const { id } = current;
  try {
    if (!skeletons.has(id)) skeletons.set(id, await loadSkeleton(id));
    if (depth && current.id === id) stage.show(skeletons.get(id));
  } catch {
    $('depthNote').textContent = 'The 3D view could not be loaded. The video still works.';
  }
}
$('open3d').addEventListener('click', () => {
  show3d(!depth);
  if (depth && video.paused) video.play().catch(() => {});
});
let jump = null; // the newest jump that waits for its video
function go(next, segment, start = true) {
  const other = current?.id !== next.id;
  load(next);
  if (all && other) fill();
  point(segment);
  handsOn = 0;
  jump = () => {
    jump = null;
    // Start a little early, so the first sign is not cut off.
    video.currentTime = Math.max(0, segment.start - 0.4);
    if (start) video.play().catch(() => {});
  };
  if (video.readyState >= 1) jump();
}

const LEFT_OUT = 'This line is left out because its English was wrong. Watch the signing.';

function unpoint() {
  marker?.removeAttribute('aria-current');
  marker = null;
}

/** Marks the line that is signed now. The full text scrolls along, unless the visitor is scrolling. */
function point(segment) {
  const button = $('list').querySelector(`[data-id="${CSS.escape(segment.id)}"]`);
  if (!button || button === marker) return;
  marker?.removeAttribute('aria-current');
  marker = button;
  marker.setAttribute('aria-current', 'true');
  const list = $('list');
  if (Date.now() - handsOn < 4000) return;
  const row = marker.parentElement;
  if (list.scrollHeight <= list.clientHeight + 1) return follow(row);
  const top = row.offsetTop - list.offsetTop;
  if (top < list.scrollTop + 20 || top + row.offsetHeight > list.scrollTop + list.clientHeight * 0.75)
    list.scrollTo({ top: top - list.clientHeight * 0.25, behavior: still ? 'auto' : 'smooth' });
}

/** On a phone the whole page scrolls under the video. Follow only when the text is already on screen. */
function follow(row) {
  if (!all || video.paused) return;
  const top = video.getBoundingClientRect().bottom;
  const box = row.getBoundingClientRect();
  if ($('list').getBoundingClientRect().top > innerHeight * 0.75 || (box.top >= top && box.bottom <= innerHeight - 20)) return;
  scrollBy({ top: box.top - top - 12, behavior: still ? 'auto' : 'smooth' });
}

function drawMarks() {
  const length = video.duration || current?.segments.at(-1)?.end;
  if (!length || !current) return;
  $('marks').replaceChildren(
    $('marks').querySelector('b'),
    ...hits
      .filter((h) => h.video.id === current.id)
      .map(({ segment }) => {
        const i = el('i');
        i.style.left = `${(segment.start / length) * 100}%`;
        i.style.width = `${((segment.end - segment.start) / length) * 100}%`;
        return i;
      }),
  );
}

const picture = (name, from) => {
  const img = el('img', { alt: '', loading: 'lazy', decoding: 'async', src: from.pictures?.[name] ?? `stills/${name}.webp` });
  img.addEventListener('error', () => (img.style.visibility = 'hidden'));
  return img;
};

const PENCIL = 'M4 20l1-4.2L16.2 4.6a1.7 1.7 0 0 1 2.4 0l.8.8a1.7 1.7 0 0 1 0 2.4L8.2 19 4 20ZM14.5 6.3l3.2 3.2';
function icon(d) {
  const make = (tag) => document.createElementNS('http://www.w3.org/2000/svg', tag);
  const svg = make('svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.append(make('path'));
  svg.firstChild.setAttribute('d', d);
  return svg;
}

function row({ video: from, segment }) {
  const time = el('time', { textContent: clock(segment.start) });
  const edited = segment.edited ? 'Corrected by us' : '';
  const text = el('span', { className: 'text' }, ...marked(segment.text));
  const button = el('button', { type: 'button', className: all ? 'go plain' : 'go' }, all ? time : el('span', { className: 'shot' }, picture(segment.id, from)), text);
  if (!all) button.append(el('span', { className: 'from' }, time, ` ${[from.title, edited].filter(Boolean).join(' · ')}`));
  else if (edited) button.append(el('span', { className: 'from', textContent: edited }));
  button.dataset.id = segment.id;
  button.addEventListener('click', () => go(from, segment));
  const item = el('li', {}, button);
  if (canSend && !from.mine) {
    const wrong = el('button', { type: 'button', className: 'wrong', title: 'Correct this line' }, icon(PENCIL));
    wrong.setAttribute('aria-label', `Correct the line at ${clock(segment.start)}`);
    wrong.addEventListener('click', () => openFix(segment));
    item.append(wrong);
  }
  return item;
}

function gapRow(gap) {
  const button = el('button', { type: 'button', className: 'go plain gap' }, el('time', { textContent: clock(gap.start) }), el('span', { textContent: 'Line left out: its English was wrong. Watch the signing.' }));
  button.addEventListener('click', () => {
    video.currentTime = gap.start;
    video.play().catch(() => {});
  });
  return el('li', {}, button);
}

function fullText() {
  const lines = current.segments.map((segment) => ({ start: segment.start, item: row({ video: current, segment }) }));
  const gaps = (current.gaps ?? []).map((gap) => ({ start: gap.start, item: gapRow(gap) }));
  return [...lines, ...gaps].sort((a, b) => a.start - b.start).map((x) => x.item);
}

function fill() {
  marker = null;
  $('list').replaceChildren(...(all ? fullText() : hits.map(row)));
  $('list').scrollTop = 0;
  $('showMatches').textContent = `Matches (${hits.length})`;
  $('showMatches').disabled = !hits.length;
  $('showMatches').setAttribute('aria-pressed', String(!all));
  $('showAll').setAttribute('aria-pressed', String(all));
}

function show(full) {
  all = full;
  fill();
  const at = video.currentTime + 0.45;
  const here = current.segments.find((x) => at >= x.start && at < x.end);
  handsOn = 0;
  if (here) point(here);
}

function card(from) {
  const open = el(
    'button',
    { type: 'button' },
    el('span', { className: 'pic' }, Object.assign(picture(from.id, from), { loading: 'eager' })),
    el('span', { className: 'hint' }, icon('M8 5.500v13l10.500-6.500Z'), 'Point here to see it move'),
    el('strong', { textContent: from.title }),
    el('small', { textContent: from.mine ? 'Added by you' : from.credit }),
    el('small', {}, el('time', { textContent: clock(from.seconds ?? from.segments.at(-1)?.end ?? 0) }), from.mine ? ` Read from ${clock(from.read[0])} to ${clock(from.read[1])}` : from.captions === false ? ' No captions in the video' : ' Has English captions'),
  );
  // A short look at the signing. It plays only while the pointer or the keyboard is on the card.
  const peek = () => {
    if (still || open.querySelector('video')) return;
    const clip = el('video', { muted: true, loop: true, playsInline: true, tabIndex: -1, src: from.mine ? from.src : `loops/${from.id}.mp4` });
    clip.addEventListener('playing', () => open.classList.add('peek'), { once: true });
    clip.addEventListener('error', stop);
    open.querySelector('.pic').append(clip);
    clip.play().catch(() => {});
  };
  const stop = () => {
    open.classList.remove('peek');
    open.querySelector('video')?.remove();
  };
  open.addEventListener('pointerenter', (event) => event.pointerType === 'mouse' && peek());
  open.addEventListener('pointerleave', () => document.activeElement !== open && stop());
  open.addEventListener('focus', () => open.matches(':focus-visible') && peek());
  open.addEventListener('blur', stop);
  open.addEventListener('click', () => {
    stop();
    openVideo(from);
    visitUrl({ v: from.id });
    $('back').focus();
  });
  return el('li', { className: `tint${(videos.indexOf(from) % 4) + 1}` }, open);
}

/** Opens one video with its full text, at a line if the link names a time. */
function openVideo(from, seconds = null) {
  $('q').value = '';
  query = '';
  hits = [];
  pose('idle');
  view('watch');
  $('summary').textContent = from.title;
  load(from);
  all = true;
  fill();
  drawMarks();
  if (seconds === null) return;
  const line = from.segments.find((s) => seconds >= s.start - 0.05 && seconds < s.end);
  go(from, line ?? { id: '', start: seconds }, false);
  $('line').textContent = line?.text ?? '';
}

/* The address says what is open, so the browser's Back button and shared links work. */
function visitUrl(params) {
  const search = new URLSearchParams(params).toString();
  const url = search ? `?${search}` : location.pathname;
  if (search !== new URLSearchParams(location.search).toString()) history.pushState(null, '', url);
}

function openUrl() {
  const params = new URLSearchParams(location.search);
  const from = videos.find((v) => v.id === params.get('v'));
  const seconds = Number(params.get('t'));
  if (from) return openVideo(from, params.has('t') && Number.isFinite(seconds) && seconds >= 0 ? seconds : null);
  $('q').value = params.get('q') ?? '';
  run($('q').value);
}

/** For a visitor's own search: shows it and remembers it in the address. */
function searchFor(text) {
  run(text);
  visitUrl(query ? { q: query } : {});
}

function view(name) {
  if (name === 'library' && document.body.dataset.view !== 'library') playWall();
  document.body.dataset.view = name;
  if (name === 'library') {
    video.pause();
    if (depth) show3d(false);
  }
}

// The mascot watches. It never signs: only people sign here.
function pose(name) {
  const header = document.querySelector('header');
  const eyes = $('mascot').getBoundingClientRect();
  const box = header.getBoundingClientRect();
  header.style.setProperty('--eye-x', `${eyes.left - box.left + eyes.width / 2}px`);
  header.style.setProperty('--eye-y', `${eyes.top - box.top + eyes.height * 0.45}px`);
  header.classList.toggle('found', name === 'found');
  const before = $('mascot').dataset.pose;
  $('mascot').dataset.pose = name;
  if (name === 'found' && before !== 'found') widen();
  if (name !== 'found' && before === 'found') {
    wide += 1;
    cell(Math.round((now.x + 1) * 4), Math.round(now.y + 1));
  }
}

/* The 3D part: the tarsier turns to the pointer or to the words you type, and the wall of videos moves with it. */
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const aim = { x: 0, y: 0 };
const now = { x: 0, y: 0 };
let moving = false;
let wide = 0; // stops an older eye animation

const cell = (column, row) => ($('turn').style.backgroundPosition = `${(column / 8) * 100}% ${(row / 3) * 100}%`);

function widen() {
  const mine = ++wide;
  for (let i = 0; i < 6; i += 1) setTimeout(() => mine === wide && cell(i, 3), i * 45);
}

function turnTo(x, y) {
  aim.x = Math.max(-1, Math.min(1, x));
  aim.y = Math.max(-1, Math.min(1, y));
  if (!moving && !still) {
    moving = true;
    requestAnimationFrame(step);
  }
}

function step() {
  now.x += (aim.x - now.x) * 0.14;
  now.y += (aim.y - now.y) * 0.14;
  $('wall').style.setProperty('--px', now.x.toFixed(3));
  $('wall').style.setProperty('--py', now.y.toFixed(3));
  if ($('mascot').dataset.pose !== 'found') {
    wide += 1;
    cell(Math.round((now.x + 1) * 4), Math.round(now.y + 1));
  }
  moving = Math.abs(aim.x - now.x) + Math.abs(aim.y - now.y) > 0.004;
  if (moving) requestAnimationFrame(step);
}

function lookAt(x, y) {
  const box = $('mascot').getBoundingClientRect();
  turnTo((x - box.left - box.width / 2) / (innerWidth * 0.38), (y - box.top - box.height * 0.45) / (innerHeight * 0.4));
}

function lookAtText() {
  const box = $('q').getBoundingClientRect();
  lookAt(Math.min(box.right, box.left + 20 + $('q').value.length * 10), box.bottom + 60);
}

function playWall() {
  if (still) return;
  for (const clip of document.querySelectorAll('.panel video')) {
    clip.currentTime = 0;
    clip.play().catch(() => {});
  }
}

if (!still) {
  const sheet = new Image();
  sheet.onload = () => {
    cell(4, 1);
    $('mascot').classList.add('live');
  };
  sheet.src = 'mascot/turn.webp';
  addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse' && document.activeElement !== $('q')) lookAt(event.clientX, event.clientY);
  });
  playWall();
}

function run(text) {
  query = text.trim();
  if (!videos.length) {
    $('summary').textContent = 'No videos have been translated yet.';
    return;
  }
  hits = query ? search(videos, query) : [];
  view(hits.length ? 'watch' : 'library');
  const exact = Boolean(hits[0]?.exact);
  pose(!query ? 'idle' : exact ? 'found' : hits.length ? 'look' : 'none'); // yellow only for a real find
  const count = new Set(hits.map((h) => h.video.id)).size;
  $('summary').textContent = !query
    ? ''
    : hits.length
      ? exact
        ? `${hits.length} ${hits.length === 1 ? 'moment' : 'moments'} in ${count} ${count === 1 ? 'video' : 'videos'}`
        : `No exact answer. ${hits.length} related ${hits.length === 1 ? 'moment' : 'moments'}`
      : `Nothing found for “${query}”. Try one simpler word, or open a video.`;
  $('near').hidden = !hits.length || exact;
  $('urgent').hidden = !isUrgent(query);
  all = false;
  fill();
  if (hits.length) {
    go(hits[0].video, hits[0].segment, false);
    $('line').replaceChildren(...marked(hits[0].segment.text));
  }
  drawMarks();
}

video.addEventListener('loadedmetadata', () => {
  drawMarks();
  jump?.();
});
video.addEventListener('timeupdate', () => {
  const at = video.currentTime + 0.45; // a jump lands 0.4 s early, but the line should already be the right one
  const now = current?.segments.find((s) => at >= s.start && at < s.end);
  const text = now?.text ?? '';
  if (now) point(now);
  if (text) {
    if ($('line').textContent !== text) $('line').replaceChildren(...marked(text));
  } else if (current?.gaps?.some((g) => at >= g.start && at < g.end)) {
    unpoint();
    $('line').textContent = LEFT_OUT;
  } else if (!current?.segments.some((s) => at >= s.end && at < s.end + 2)) {
    // A short pause keeps the last line, so the text does not flicker. A longer one clears it.
    unpoint();
    $('line').textContent = '';
  }
  showTime();
});
video.addEventListener('error', () => {
  if (current) $('line').textContent = 'This video could not be loaded. Try again in a minute.';
});
$('speed').addEventListener('change', (event) => {
  rate = Number(event.target.value);
  video.playbackRate = rate;
});
/* The controls sit under the video, so they never cover the signing. */
function showTime() {
  const length = video.duration || current?.seconds || 0;
  const at = Math.min(video.currentTime, length);
  $('marks').querySelector('b').style.left = `${length ? (at / length) * 100 : 0}%`;
  $('marks').setAttribute('aria-valuemax', String(Math.round(length)));
  $('marks').setAttribute('aria-valuenow', String(Math.round(at)));
  $('marks').setAttribute('aria-valuetext', `${clock(at)} of ${clock(length)}`);
  $('clock').textContent = `${clock(at)} / ${clock(length)}`;
}
function showPlay() {
  $('controls').classList.toggle('playing', !video.paused);
  $('play').querySelector('span').textContent = video.paused ? 'Play' : 'Pause';
}
function toggle() {
  if (video.paused) video.play().catch(() => {});
  else video.pause();
}
const seek = (seconds) => video.duration && (video.currentTime = Math.max(0, Math.min(video.duration - 0.1, seconds)));
for (const kind of ['play', 'pause', 'ended']) video.addEventListener(kind, showPlay);
for (const kind of ['loadedmetadata', 'seeking', 'emptied']) video.addEventListener(kind, showTime);
video.addEventListener('click', () => !document.fullscreenElement && toggle());
$('play').addEventListener('click', toggle);
$('sound').addEventListener('click', () => {
  video.muted = !video.muted;
  $('sound').setAttribute('aria-pressed', String(!video.muted));
});
$('full').addEventListener('click', () => {
  if (video.requestFullscreen) video.requestFullscreen().catch(() => {});
  else video.webkitEnterFullscreen?.();
});
document.addEventListener('fullscreenchange', () => (video.controls = document.fullscreenElement === video));

const bar = $('marks');
const seekTo = (event) => {
  const box = bar.getBoundingClientRect();
  seek(((event.clientX - box.left) / box.width) * video.duration);
};
bar.addEventListener('pointerdown', (event) => {
  bar.setPointerCapture(event.pointerId);
  seekTo(event);
});
bar.addEventListener('pointermove', (event) => bar.hasPointerCapture(event.pointerId) && seekTo(event));
bar.addEventListener('keydown', (event) => {
  const to = { ArrowRight: video.currentTime + 5, ArrowUp: video.currentTime + 5, ArrowLeft: video.currentTime - 5, ArrowDown: video.currentTime - 5, Home: 0, End: video.duration }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  seek(to);
});
$('showMatches').addEventListener('click', () => show(false));
$('showAll').addEventListener('click', () => show(true));
for (const kind of ['wheel', 'touchmove', 'keydown']) addEventListener(kind, () => (handsOn = Date.now()), { passive: true });
$('back').addEventListener('click', () => {
  $('q').value = '';
  searchFor('');
  $('q').focus();
});
$('examples').addEventListener('click', (event) => {
  const example = event.target.closest('button');
  if (!example) return;
  $('q').value = example.textContent;
  searchFor(example.textContent);
  $('main').focus({ preventScroll: true });
});
$('q').addEventListener('input', () => {
  pose($('q').value.trim() ? 'look' : 'idle');
  lookAtText();
});
$('search').addEventListener('submit', (event) => {
  event.preventDefault();
  searchFor($('q').value);
});
addEventListener('popstate', () => {
  closeCamera();
  if ($('fix').open) $('fix').close();
  video.pause();
  if (videos.length) openUrl();
});

/* Copy a link to the line that is signed now */
let copied = null;
$('copy').addEventListener('click', async () => {
  const at = video.currentTime + 0.45;
  const line = current.segments.find((s) => at >= s.start && at < s.end);
  const seconds = Math.round((line?.start ?? video.currentTime) * 10) / 10;
  const link = `${location.origin}${location.pathname}?${new URLSearchParams({ v: current.id, t: seconds })}`;
  clearTimeout(copied);
  try {
    await navigator.clipboard.writeText(link);
    $('copyText').textContent = `Copied ${clock(seconds)}`;
  } catch {
    prompt('Copy this link:', link);
  }
  copied = setTimeout(() => ($('copyText').textContent = 'Copy link'), 2500);
});

/* Correct a line */
let canSend = false;
let fixing = null;
function openFix(segment) {
  fixing = segment;
  $('fixOld').textContent = `Now: ${segment.text}`;
  $('fixText').value = segment.text;
  $('fixStatus').textContent = '';
  $('fix').showModal();
}
$('fixCancel').addEventListener('click', () => $('fix').close());
$('fixForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const text = $('fixText').value.trim();
  const send = event.submitter ?? $('fixForm').querySelector('[type=submit]');
  if (text === fixing.text) {
    $('fixStatus').textContent = 'Change the line first.';
    return;
  }
  send.disabled = true;
  try {
    await ask('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ segment_id: fixing.id, correction: text }),
    });
    $('fixStatus').textContent = 'Sent to Sign-Speak. The line here stays the same until it is checked.';
  } catch (error) {
    $('fixStatus').textContent = error.message;
  } finally {
    send.disabled = false;
  }
});

/* Sign a question */
let stream = null;
let recorder = null;
let timer = null;
let visit = 0; // goes up when the camera closes, so a late answer is ignored
const status = (text) => ($('cameraStatus').textContent = text);

function closeCamera() {
  visit += 1;
  clearInterval(timer);
  if (recorder?.state === 'recording') {
    recorder.onstop = null;
    recorder.stop();
  }
  recorder = null;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  $('preview').srcObject = null;
  $('camera').hidden = true;
  $('record').textContent = 'Start recording';
  $('record').disabled = false;
}

$('sign').addEventListener('click', async () => {
  if (stream) return;
  const mine = ++visit;
  $('camera').hidden = false;
  $('camera').scrollIntoView({ block: 'center' });
  $('record').disabled = true;
  status('Allow the camera to sign your question.');
  try {
    const opened = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } } });
    if (mine !== visit) return opened.getTracks().forEach((track) => track.stop());
    stream = opened;
    $('preview').srcObject = stream;
    await $('preview').play();
    $('record').disabled = false;
    status(`Sign one short question, up to ${RECORD_SECONDS} seconds.`);
  } catch {
    if (mine === visit) status('The camera is not available. You can type your question instead.');
  }
});
$('closeCamera').addEventListener('click', () => {
  closeCamera();
  $('sign').focus();
});

$('record').addEventListener('click', () => {
  if (recorder?.state === 'recording') return recorder.stop();
  const type = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
  const parts = [];
  const mine = visit;
  recorder = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 1_500_000 });
  recorder.ondataavailable = (event) => event.data.size && parts.push(event.data);
  recorder.onstop = () => {
    clearInterval(timer);
    $('record').textContent = 'Start recording';
    translate(new Blob(parts, { type: recorder.mimeType }), mine);
  };
  recorder.start();
  $('record').textContent = 'Stop and translate';
  let left = RECORD_SECONDS;
  status(`Recording. ${left} seconds left.`);
  timer = setInterval(() => {
    left -= 1;
    status(`Recording. ${left} seconds left.`);
    if (left <= 0 && recorder?.state === 'recording') recorder.stop();
  }, 1000);
});

async function translate(blob, mine) {
  $('record').disabled = true;
  status('Translating your signing.');
  try {
    let job = await ask('/api/clips', { method: 'POST', headers: { 'Content-Type': blob.type.split(';')[0] }, body: blob });
    const { id } = job;
    for (let i = 0; !['completed', 'failed', 'canceled'].includes(job.status); i += 1) {
      if (mine !== visit) return;
      if (i > 90) throw new Error('This is taking too long. Try again, or type your question.');
      await new Promise((done) => setTimeout(done, 1500));
      job = await ask(`/api/clips/${id}`);
    }
    if (mine !== visit) return;
    if (job.status !== 'completed' || !job.text?.trim()) throw new Error('No signing was recognised. Try again in better light.');
    // The person checks the English before it is used.
    $('q').value = job.text.trim();
    pose('look');
    closeCamera();
    $('summary').textContent = 'Is the English in the search box what you signed? Change it if not, then press Search.';
    $('q').focus();
  } catch (error) {
    if (mine !== visit) return;
    status(error.message);
    $('record').disabled = false;
  }
}

setupAdd({
  ask,
  added(entry) {
    videos.unshift(entry);
    $('library').replaceChildren(...videos.map(card));
    openVideo(entry, entry.segments[0].start);
    visitUrl({ v: entry.id });
    $('back').focus();
  },
});

try {
  const library = await ask('/api/library');
  videos = library.videos;
  canSend = library.signing;
  $('sign').hidden = !(library.signing && navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
  $('addOpen').hidden = !(library.signing && window.MediaRecorder && HTMLCanvasElement.prototype.captureStream);
  $('library').replaceChildren(...videos.map(card));
  openUrl();
} catch (error) {
  $('summary').textContent = error.message;
}
