// Add your own video: mark the signer, and only that part, without sound, goes to IRIS 5.
// The file itself never leaves the browser.
import { clock } from './search.js';

const $ = (id) => document.getElementById(id);
const MOST = 60; // seconds that are read at a time
const SMALLEST = 0.1;
const WHOLE = { x: 0, y: 0, w: 1, h: 1 };
const PLACES = {
  whole: WHOLE,
  'bottom right': { x: 0.62, y: 0.5, w: 0.38, h: 0.5 },
  'bottom left': { x: 0, y: 0.5, w: 0.38, h: 0.5 },
  'top right': { x: 0.62, y: 0, w: 0.38, h: 0.5 },
  'top left': { x: 0, y: 0, w: 0.38, h: 0.5 },
};
const limit = (n, low, high) => Math.max(low, Math.min(high, n));

/** The marked part in pixels of the video, and the size it is sent at. */
export function cut(box, width, height) {
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  const w = box.w * width;
  const h = box.h * height;
  const scale = Math.min(2, 640 / Math.max(w, h)); // a small signer is enlarged, a big one made smaller
  return { x: box.x * width, y: box.y * height, w, h, outW: even(w * scale), outH: even(h * scale) };
}

/** Lines come back timed from the start of the part. This moves them to their place in the whole video. */
export function place(segments, offset, id) {
  return segments
    .filter((s) => s.text?.trim() && Number.isFinite(s.start) && Number.isFinite(s.end))
    .map((s, i) => ({ id: `${id}-${i}`, start: s.start + offset, end: s.end + offset, text: s.text.trim() }));
}

const recordType = () => ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));

/** The first recording on a page starts slowly and can lose seconds. This wakes the recorder before the real one. */
async function warmUp(canvas, type) {
  const stream = canvas.captureStream(30);
  const recorder = new MediaRecorder(stream, type ? { mimeType: type } : {});
  const paint = canvas.getContext('2d');
  const tick = setInterval(() => paint.drawImage(canvas, 0, 0), 33);
  await new Promise((done) => {
    let size = 0;
    recorder.ondataavailable = (event) => (size += event.data.size) > 20_000 && done();
    recorder.start(200);
    setTimeout(done, 2500);
  });
  clearInterval(tick);
  await new Promise((done) => {
    recorder.onstop = done;
    recorder.stop();
  });
  stream.getTracks().forEach((track) => track.stop());
}

export function setupAdd({ ask, added }) {
  const dialog = $('add');
  const video = $('addVideo');
  let file = null;
  let link = null;
  let box = { ...WHOLE };
  let visit = 0; // goes up when the window closes, so late work is dropped
  let stopRecording = null;
  let count = 0;
  const say = (text) => ($('addStatus').textContent = text);

  function draw() {
    const mark = $('mark');
    mark.style.left = `${box.x * 100}%`;
    mark.style.top = `${box.y * 100}%`;
    mark.style.width = `${box.w * 100}%`;
    mark.style.height = `${box.h * 100}%`;
    for (const button of $('places').querySelectorAll('button')) {
      const p = PLACES[button.dataset.place];
      button.setAttribute('aria-pressed', String(['x', 'y', 'w', 'h'].every((k) => Math.abs(p[k] - box[k]) < 0.001)));
    }
  }

  function showStart() {
    const start = Number($('addStart').value);
    const end = Math.min(video.duration, start + MOST);
    $('addRange').textContent = `Reads ${clock(start)} to ${clock(end)}`;
    $('addStart').setAttribute('aria-valuetext', `${clock(start)}`);
  }

  function busy(on) {
    for (const id of ['addRead', 'addStart', 'addFile']) $(id).disabled = on;
    for (const button of $('places').querySelectorAll('button')) button.disabled = on;
    $('stage').classList.toggle('busy', on);
  }

  function reset() {
    visit += 1;
    stopRecording?.();
    video.pause();
    video.removeAttribute('src');
    video.load();
    if (link) URL.revokeObjectURL(link);
    link = null;
    file = null;
    $('addFile').value = '';
    $('addMark').hidden = true;
    $('addRead').hidden = true;
    busy(false);
    say('');
  }

  $('addOpen').addEventListener('click', () => {
    dialog.showModal();
    say('');
  });
  $('addCancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', reset);

  $('addFile').addEventListener('change', () => {
    const picked = $('addFile').files[0];
    if (!picked) return;
    if (link) URL.revokeObjectURL(link);
    file = picked;
    link = URL.createObjectURL(file);
    $('addMark').hidden = true;
    $('addRead').hidden = true;
    say('Opening the video.');
    video.src = link;
  });
  const ready = () => {
    if (!video.videoWidth || !Number.isFinite(video.duration)) return;
    if (!$('addMark').hidden) return;
    box = { ...WHOLE };
    $('addStart').max = String(Math.max(0, Math.floor(video.duration - 1)));
    $('addStart').value = '0';
    $('startRow').hidden = video.duration <= MOST;
    $('addMark').hidden = false;
    $('addRead').hidden = false;
    video.currentTime = Math.min(0.1, video.duration / 2);
    draw();
    showStart();
    say('');
  };
  video.addEventListener('loadedmetadata', () => {
    if (!video.videoWidth) return say('This file has no picture. Choose a video.');
    if (Number.isFinite(video.duration)) return ready();
    video.currentTime = 1e7; // some recordings only tell their length once the end was reached
  });
  video.addEventListener('durationchange', ready);
  video.addEventListener('error', () => link && say('This browser cannot open that file. Try an MP4 or WebM video.'));
  $('addStart').addEventListener('input', () => {
    video.currentTime = Number($('addStart').value);
    showStart();
  });

  $('places').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    box = { ...PLACES[button.dataset.place] };
    draw();
  });

  /* Drag on the picture to draw the box. With the keyboard: arrows move it, Shift and arrows change its size. */
  const stage = $('stage');
  let from = null;
  const point = (event) => {
    const r = stage.getBoundingClientRect();
    return { x: limit((event.clientX - r.left) / r.width, 0, 1), y: limit((event.clientY - r.top) / r.height, 0, 1) };
  };
  stage.addEventListener('pointerdown', (event) => {
    if ($('addRead').disabled) return;
    stage.setPointerCapture(event.pointerId);
    from = point(event);
  });
  stage.addEventListener('pointermove', (event) => {
    if (!from) return;
    const to = point(event);
    const w = Math.max(SMALLEST, Math.abs(to.x - from.x));
    const h = Math.max(SMALLEST, Math.abs(to.y - from.y));
    if (Math.abs(to.x - from.x) < 0.03 && Math.abs(to.y - from.y) < 0.03) return; // a click is not a box
    box = { x: limit(Math.min(from.x, to.x), 0, 1 - w), y: limit(Math.min(from.y, to.y), 0, 1 - h), w, h };
    draw();
  });
  for (const kind of ['pointerup', 'pointercancel']) stage.addEventListener(kind, () => (from = null));
  stage.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[event.key];
    if (!step || $('addRead').disabled) return;
    event.preventDefault();
    if (event.shiftKey) {
      box.w = limit(box.w + step[0], SMALLEST, 1 - box.x);
      box.h = limit(box.h + step[1], SMALLEST, 1 - box.y);
    } else {
      box.x = limit(box.x + step[0], 0, 1 - box.w);
      box.y = limit(box.y + step[1], 0, 1 - box.h);
    }
    draw();
  });

  /** Plays the part once and records only what is inside the box. */
  async function record(start, mine) {
    const part = cut(box, video.videoWidth, video.videoHeight);
    const canvas = Object.assign(document.createElement('canvas'), { width: part.outW, height: part.outH });
    const paint = canvas.getContext('2d', { willReadFrequently: true }); // the recorder reads every picture back
    const copy = () => paint.drawImage(video, part.x, part.y, part.w, part.h, 0, 0, part.outW, part.outH);
    video.muted = true;
    video.playbackRate = 1;
    if (Math.abs(video.currentTime - start) > 0.01) {
      await new Promise((done) => {
        video.addEventListener('seeked', done, { once: true });
        video.currentTime = start;
      });
    }
    if (mine !== visit) return null;
    copy();
    const type = recordType();
    await warmUp(canvas, type);
    if (mine !== visit) return null;
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 1_200_000 });
    const parts = [];
    const shots = []; // a small picture for each second
    let last = start;
    let gap = 0; // the longest time without a new picture
    recorder.ondataavailable = (event) => event.data.size && parts.push(event.data);
    const end = Math.min(video.duration, start + MOST);
    return new Promise((done, fail) => {
      let over = false;
      const finish = (error) => {
        if (over) return;
        over = true;
        stopRecording = null;
        document.removeEventListener('visibilitychange', hidden);
        video.removeEventListener('ended', ended);
        video.pause();
        recorder.onstop = () => {
          stream.getTracks().forEach((track) => track.stop());
          if (error) fail(error);
          else done({ blob: new Blob(parts, { type: recorder.mimeType }), shots, gap });
        };
        if (recorder.state === 'inactive') recorder.onstop();
        else recorder.stop();
      };
      const ended = () => finish();
      // Browsers slow down hidden pages, and that would lose signing.
      const hidden = () => document.hidden && finish(new Error('Keep this page open while it reads. Press the button to start again.'));
      stopRecording = () => finish(new Error('Stopped.'));
      document.addEventListener('visibilitychange', hidden);
      video.addEventListener('ended', ended);
      const frame = (_, info) => {
        if (over) return;
        copy();
        const at = info?.mediaTime ?? video.currentTime;
        gap = Math.max(gap, at - last);
        last = at;
        if (shots.length <= at - start) {
          const small = Object.assign(document.createElement('canvas'), { width: 176, height: 176 });
          const side = Math.min(part.outW, part.outH);
          small.getContext('2d').drawImage(canvas, (part.outW - side) / 2, (part.outH - side) / 2, side, side, 0, 0, 176, 176);
          shots.push(small.toDataURL('image/jpeg', 0.75));
          say(`Reading the marked part. ${Math.max(0, Math.ceil(end - at))} seconds left. Keep this page open.`);
        }
        if (at >= end - 0.02) return finish();
        next();
      };
      const next = () => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(frame) : requestAnimationFrame(frame));
      recorder.start(1000);
      next();
      video.play().catch(() => finish(new Error('The video did not play. Try again.')));
    });
  }

  $('addRead').addEventListener('click', async () => {
    const mine = visit;
    const start = Math.min(Number($('addStart').value), Math.max(0, video.duration - 0.5));
    busy(true);
    try {
      await ask('/api/videos/room');
      if (mine !== visit) return;
      const part = await record(start, mine);
      if (!part || mine !== visit) return;
      if (part.gap > 0.7) throw new Error('The video did not play smoothly, so some signing was lost. Close other programs and try again.');
      say('IRIS 5 is reading the signing. This can take a minute or two.');
      let job = await ask('/api/videos', { method: 'POST', headers: { 'Content-Type': part.blob.type.split(';')[0] }, body: part.blob });
      const { id } = job;
      for (let i = 0; !['completed', 'failed', 'canceled'].includes(job.status); i += 1) {
        if (mine !== visit) return;
        if (i > 150) throw new Error('This is taking too long. Try again later.');
        await new Promise((next) => setTimeout(next, 2000));
        job = await ask(`/api/clips/${id}`);
      }
      if (mine !== visit) return;
      if (job.status !== 'completed') throw new Error('IRIS 5 could not read this recording. Try again, or use another browser.');
      const name = `mine-${(count += 1)}`;
      const segments = place(job.segments ?? [], start, name);
      if (!segments.length) throw new Error('No signing was recognised. Mark the signer more closely, with both hands inside the box, and try again.');
      const pictures = Object.fromEntries(segments.map((s) => [s.id, part.shots[limit(Math.floor((s.start + s.end) / 2 - start), 0, part.shots.length - 1)]]));
      const entry = {
        id: name,
        mine: true,
        title: file.name.replace(/\.[^.]+$/, '') || 'Your video',
        src: link,
        seconds: video.duration,
        read: [start, Math.min(video.duration, start + MOST)],
        sound: true,
        pictures: { ...pictures, [name]: part.shots[0] },
        segments,
      };
      link = null; // the library uses this file now, so closing must not drop it
      dialog.close();
      added(entry);
    } catch (error) {
      if (mine !== visit) return;
      say(error.message);
      busy(false);
    }
  });
}
