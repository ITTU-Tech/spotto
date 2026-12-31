// The 3D view: the real signer's body, hands and face as lines that you can turn around.
// Every point is measured from the video (skeleton.py). Nothing here makes up a sign: no data means no hand.

const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const PALM = [0, 1, 5, 9, 13, 17];
const LEFT = 8;
const RIGHT = 29;
const FACE = 50;
const EYES = [[22, 24, 23, 25], [26, 28, 27, 29]].map((eye) => eye.map((i) => FACE + i)); // two corners, upper and lower lid
const BROWS = [[16, 17, 18], [19, 20, 21]].map((brow) => brow.map((i) => FACE + i));
const LIPS = [30, 31, 32, 33, 34, 35, 36, 37].map((i) => FACE + i);
const CROWN = FACE;
const CHIN = FACE + 8;
const NOSE = FACE + 38;
// A soft, plain figure: one skin, one shirt, a calm stage. The face keeps its brows, eyes and mouth, because they are part of ASL.
const STAGE = [0, 58, 66];
const SKIN = [244, 203, 162];
const PALE = [255, 226, 199];
const SHADE = [221, 172, 130];
const SHIRT = [58, 152, 158];
const SEAM = [38, 122, 129];
const HAIR = [78, 50, 38];

export async function loadSkeleton(id) {
  const res = await fetch(`skeleton/${id}.bin`);
  if (!res.ok) throw new Error('The 3D view could not be loaded. Try again.');
  return readSkeleton(await res.arrayBuffer());
}

export function readSkeleton(buffer) {
  const head = new DataView(buffer);
  if (head.byteLength < 16 || head.getUint32(0) !== 0x53505431) throw new Error('This is not a skeleton file.');
  const points = Math.round(head.getFloat32(4, true));
  const fps = head.getFloat32(8, true);
  const frames = head.getUint32(12, true);
  return { points, fps, frames, data: new Int16Array(buffer, 16, points * frames * 3) };
}

/** The points at a time, between two measured frames. A point that is missing in either frame is null. */
export function pointsAt(s, seconds) {
  const at = Math.max(0, Math.min(s.frames - 1, seconds * s.fps));
  const a = Math.floor(at);
  const b = Math.min(s.frames - 1, a + 1);
  const out = [];
  for (let i = 0; i < s.points; i += 1) {
    const p = (a * s.points + i) * 3;
    const q = (b * s.points + i) * 3;
    const near = at - a < 0.5 ? p : q;
    if (s.data[near] === -32768) out.push(null);
    else {
      const mix = s.data[p] === -32768 || s.data[q] === -32768 ? null : at - a;
      out.push([0, 1, 2].map((c) => (mix === null ? s.data[near + c] : s.data[p + c] + (s.data[q + c] - s.data[p + c]) * mix) / 1000));
    }
  }
  return out;
}

/** Draws into the canvas while `open`. `time()` gives the place in the video. */
export function skeletonView(canvas, time) {
  const ctx = canvas.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let skeleton = null;
  let rest = null; // this signer's face at rest
  let open = false;
  let turn = 0;
  let tilt = 0.08;
  let wanted = turn;
  let drag = null;
  let last = '';
  const side = (angle) => Math.max(-1.25, Math.min(1.25, angle)); // further round, the body would hide the hands

  const project = ([x, y, z], w, h) => {
    const depth = z + 0.35; // turns around the middle of the hands and the body
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const x1 = x * c + depth * s;
    const z1 = depth * c - x * s;
    const y1 = (y - 0.2) * Math.cos(tilt) - z1 * Math.sin(tilt);
    const z2 = z1 * Math.cos(tilt) + (y - 0.2) * Math.sin(tilt);
    const near = 5 / (5 + z2);
    const unit = Math.min(w / 2.6, h / 2.7) * near;
    return [w / 2 + x1 * unit, h * 0.525 + y1 * unit, z2, near];
  };

  // Near is bright, far is a little dimmer.
  const ink = (colour, depth) => {
    const k = Math.max(0.72, Math.min(1, 0.95 - depth * 0.3));
    return `rgb(${colour.map((c, i) => Math.round(STAGE[i] + (c - STAGE[i]) * k)).join()})`;
  };

  /** One soft line through all points, that can get thinner towards its end. */
  function ribbon(points, colour, from, to, edge = 0, rim = STAGE) {
    const p = points.filter(Boolean);
    if (p.length < 2) return;
    const dots = [];
    for (let i = 0; i < p.length - 1; i += 1) {
      const [a, b, c, d] = [p[Math.max(0, i - 1)], p[i], p[i + 1], p[Math.min(p.length - 1, i + 2)]];
      for (let k = 0; k < 6; k += 1) {
        const t = k / 6;
        dots.push([0, 1, 2, 3].map((n) => b[n] + 0.5 * t * (c[n] - a[n] + t * (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n] + t * (3 * (b[n] - c[n]) + d[n] - a[n])))));
      }
    }
    dots.push(p.at(-1));
    for (const under of edge ? [true, false] : [false]) {
      for (let i = 1; i < dots.length; i += 1) {
        const a = dots[i - 1];
        const b = dots[i];
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.lineWidth = (from + (to - from) * (i / dots.length)) * b[3] ** 2 + (under ? edge : 0);
        ctx.strokeStyle = under ? ink(rim, b[2]) : typeof colour === 'string' ? colour : ink(colour, b[2]);
        ctx.stroke();
      }
    }
  }

  /** What the face does, in shares of its height: brows up or down, eyes open, mouth wide, open and curved. */
  function faceOf(p) {
    const [crown, chin] = [p[CROWN], p[CHIN]];
    const parts = [...BROWS.flat(), ...EYES.flat(), ...LIPS].map((i) => p[i]);
    if (!crown || !chin || parts.some((q) => !q)) return null;
    const tall = Math.hypot(crown[0] - chin[0], crown[1] - chin[1]);
    const mean = (ids, c) => ids.reduce((sum, i) => sum + p[i][c], 0) / ids.length;
    const gap = (a, b) => Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1]) / tall;
    const [left, , top, , right, , bottom] = LIPS;
    return {
      brow: (mean(EYES.flat(), 1) - mean(BROWS.flat(), 1)) / tall,
      eye: (gap(EYES[0][2], EYES[0][3]) + gap(EYES[1][2], EYES[1][3])) / 2,
      wide: gap(left, right),
      open: gap(top, bottom),
      curve: ((p[top][1] + p[bottom][1]) / 2 - (p[left][1] + p[right][1]) / 2) / tall,
    };
  }

  // The same simple face for everyone: two eyes, two brows and a mouth. It moves by how much the signer's own face leaves its rest.
  function drawFace(aside, face, depth) {
    if (!face || !rest) return;
    const change = (name, limit) => Math.max(-limit, Math.min(limit, face[name] - rest[name]));
    const middleX = aside * 0.5;
    const squeeze = 1 - Math.abs(aside) * 0.55;
    ctx.strokeStyle = ctx.fillStyle = ink(HAIR, depth);
    ctx.lineWidth = 0.026;
    for (const s of [-1, 1]) {
      const x = middleX + s * 0.17 * squeeze;
      const lift = -0.15 - change('brow', 0.06);
      ctx.beginPath();
      ctx.ellipse(x, -0.03, 0.028, Math.max(0.007, 0.032 * Math.min(1.15, face.eye / Math.max(rest.eye, 0.01))), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - 0.075 * squeeze, lift + 0.012);
      ctx.quadraticCurveTo(x, lift - 0.022, x + 0.075 * squeeze, lift + 0.012);
      ctx.stroke();
    }
    const half = 0.1 * squeeze * Math.max(0.6, Math.min(1.35, face.wide / rest.wide));
    const bend = 0.03 + change('curve', 0.03) * 1.5;
    const open = Math.max(0, Math.min(0.12, change('open', 0.2) * 0.8));
    ctx.strokeStyle = ctx.fillStyle = ink([172, 92, 74], depth);
    ctx.lineWidth = 0.028;
    ctx.beginPath();
    ctx.moveTo(middleX - half, 0.26);
    ctx.quadraticCurveTo(middleX, 0.26 + bend - open * 0.5, middleX + half, 0.26);
    ctx.quadraticCurveTo(middleX, 0.26 + bend + open * 1.6, middleX - half, 0.26);
    ctx.fill();
    ctx.stroke();
  }

  function draw() {
    if (!open) return;
    requestAnimationFrame(draw);
    if (!skeleton) return;
    const ratio = Math.min(2, devicePixelRatio || 1);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    turn += (wanted - turn) * (calm ? 1 : 0.12);
    const at = time();
    const state = [at.toFixed(3), turn.toFixed(4), tilt.toFixed(3), w, h].join();
    if (state === last) return; // nothing moved, so nothing to draw
    last = state;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = ctx.lineJoin = 'round';
    const now = pointsAt(skeleton, at).map((p) => p && project(p, w, h));
    const depthOf = (ids) => {
      const seen = ids.map((i) => now[i]).filter(Boolean);
      return seen.length ? seen.reduce((sum, p) => sum + p[2], 0) / seen.length : 0;
    };
    const middle = (a, b) => a && b && a.map((v, i) => (v + b[i]) / 2);
    const neck = middle(now[0], now[1]);
    const unit = Math.min(w / 2.6, h / 2.7);
    const parts = [];
    const add = (depth, paint) => parts.push({ depth, paint });

    const crown = now[CROWN];
    const chin = now[CHIN];
    const nose = now[NOSE];
    // The shirt: sloping shoulders, and it fades into the stage below, where the video ends too.
    if (neck && now[6] && now[7]) {
      add(depthOf([0, 1]) + 0.25, () => {
        const round = unit * 0.2 * neck[3];
        const collar = unit * 0.1;
        const [a, b] = now[0][0] < now[1][0] ? [now[0], now[1]] : [now[1], now[0]];
        const [c, d] = now[0][0] < now[1][0] ? [now[6], now[7]] : [now[7], now[6]];
        ctx.beginPath();
        ctx.moveTo(neck[0] - collar, neck[1] - unit * 0.1);
        ctx.quadraticCurveTo((neck[0] + a[0]) / 2, neck[1] + unit * 0.01, a[0], a[1] + unit * 0.05);
        ctx.quadraticCurveTo(a[0] + (c[0] - a[0]) * 0.35 + unit * 0.04, (a[1] + c[1]) / 2, c[0], c[1]);
        ctx.lineTo(d[0], d[1]);
        ctx.quadraticCurveTo(b[0] + (d[0] - b[0]) * 0.35 - unit * 0.04, (b[1] + d[1]) / 2, b[0], b[1] + unit * 0.05);
        ctx.quadraticCurveTo((neck[0] + b[0]) / 2, neck[1] + unit * 0.01, neck[0] + collar, neck[1] - unit * 0.1);
        ctx.closePath();
        ctx.lineWidth = round;
        ctx.strokeStyle = ctx.fillStyle = ink(SEAM, neck[2] - 0.2);
        ctx.stroke();
        ctx.fill();
        const low = Math.min(h, (c[1] + d[1]) / 2 + round * 0.5);
        const fade = ctx.createLinearGradient(0, low - unit * 0.6, 0, low);
        fade.addColorStop(0, 'rgba(0,0,0,0)');
        fade.addColorStop(1, '#000');
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = fade;
        ctx.fillRect(0, low - unit * 0.6, w, h);
        ctx.globalCompositeOperation = 'source-over';
      });
    }
    if (crown && chin && nose && neck) {
      const tall = Math.max(Math.hypot(crown[0] - chin[0], crown[1] - chin[1]), unit * 0.4);
      const front = middle(crown, chin);
      const aside = Math.max(-0.5, Math.min(0.5, (nose[0] - front[0]) / tall)); // how far the head is turned
      const lean = Math.atan2(chin[0] - crown[0], chin[1] - crown[1]);
      add(front[2] + 0.1, () => {
        ribbon([[front[0] - aside * tall * 0.5, chin[1] - tall * 0.18, neck[2], neck[3]], [neck[0], neck[1] - unit * 0.07, neck[2], neck[3]]], SHADE, unit * 0.22, unit * 0.25);
        ctx.save();
        ctx.translate(front[0] - aside * tall * 0.45, front[1]);
        ctx.rotate(-lean);
        ctx.scale(tall, tall);
        const head = (grow) => {
          ctx.beginPath();
          ctx.moveTo(0, -0.68 - grow);
          ctx.bezierCurveTo(0.34 + grow, -0.68 - grow, 0.45 + grow, -0.42, 0.43 + grow, -0.08);
          ctx.bezierCurveTo(0.41 + grow, 0.26, 0.2 + aside * 0.12, 0.52 + grow, aside * 0.2, 0.52 + grow);
          ctx.bezierCurveTo(-0.2 + aside * 0.12, 0.52 + grow, -0.41 - grow, 0.26, -0.43 - grow, -0.08);
          ctx.bezierCurveTo(-0.45 - grow, -0.42, -0.34 - grow, -0.68 - grow, 0, -0.68 - grow);
          ctx.closePath();
        };
        // Hair: a bob behind the head, and a fringe that turns with it.
        ctx.fillStyle = ink(HAIR, front[2]);
        ctx.beginPath();
        ctx.roundRect(-0.52 - aside * 0.25, -0.76, 1.04, 1.2, [0.52, 0.52, 0.3, 0.3]);
        ctx.fill();
        head(0);
        ctx.fillStyle = ink(SKIN, front[2]);
        ctx.fill();
        head(0.03);
        ctx.clip();
        ctx.beginPath();
        ctx.ellipse(0.2 - aside * 0.9, -0.72, 0.5, 0.36, 0.25, 0, Math.PI * 2);
        ctx.ellipse(-0.3 - aside * 0.9, -0.66, 0.34, 0.42, 0.2, 0, Math.PI * 2);
        ctx.fillStyle = ink(HAIR, front[2]);
        ctx.fill();
        ctx.restore();
        ctx.save();
        ctx.translate(front[0] - aside * tall * 0.45, front[1]);
        ctx.rotate(-lean);
        ctx.scale(tall, tall);
        drawFace(aside, faceOf(now), front[2]);
        ctx.restore();
      });
    }
    for (const [side, hand] of [[0, LEFT], [1, RIGHT]]) {
      const [shoulder, elbow, wrist] = [now[side], now[2 + side], now[4 + side]];
      if (shoulder && elbow && wrist) {
        const cuff = elbow.map((v, i) => v + (wrist[i] - v) * 0.3);
        const top = [shoulder[0], shoulder[1] + unit * 0.03, shoulder[2], shoulder[3]];
        add(depthOf([2 + side, 4 + side]), () => {
          // Upper arm, then the forearm over it, then the end of the sleeve over the forearm.
          ribbon([top, elbow], SHIRT, unit * 0.23, unit * 0.18, unit * 0.014, SEAM);
          if (now[hand]) ribbon([elbow, wrist], SKIN, unit * 0.15, unit * 0.085, unit * 0.012, SHADE);
          ribbon([elbow, now[hand] ? cuff : wrist], SHIRT, unit * 0.18, unit * 0.165);
        });
      }
      const palm = PALM.map((i) => now[hand + i]);
      if (palm.some((p) => !p)) continue;
      const deep = depthOf(PALM.map((i) => hand + i));
      const big = Math.hypot(...[0, 1].map((i) => palm[3][i] - palm[0][i]));
      const finger = Math.max(unit * 0.054, Math.min(unit * 0.07, big * 0.27));
      const across = (palm[2][0] - palm[0][0]) * (palm[5][1] - palm[0][1]) - (palm[2][1] - palm[0][1]) * (palm[5][0] - palm[0][0]);
      const inside = hand === RIGHT ? across < 0 : across > 0; // the palm faces us, not the back
      const nail = (f) => {
        const [a, b] = [f[2], f[3]];
        const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (inside || long < finger * 0.5) return; // nails sit on the back of the fingers
        const at = (k) => a.map((v, i) => v + (b[i] - v) * k);
        ribbon([at(0.8), at(1.08)], PALE, finger * 0.5, finger * 0.46);
      };
      const drawPalm = () => {
        ctx.beginPath();
        palm.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        for (const [width, colour] of [[finger * 1.25, ink(SHADE, deep)], [finger, ink(SKIN, deep)]]) {
          ctx.lineWidth = width;
          ctx.strokeStyle = ctx.fillStyle = colour;
          ctx.stroke();
          ctx.fill();
        }
        if (!inside) return;
        // The palm is lighter, so a glance tells the palm from the back.
        const centre = [0, 1].map((n) => palm.reduce((sum, p) => sum + p[n], 0) / palm.length);
        ctx.beginPath();
        palm.forEach((p, i) => {
          const [x, y] = [0, 1].map((n) => centre[n] + (p[n] - centre[n]) * 0.72);
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        });
        ctx.closePath();
        ctx.lineWidth = finger * 0.5;
        ctx.strokeStyle = ctx.fillStyle = ink(PALE, deep);
        ctx.stroke();
        ctx.fill();
      };
      add(deep - 0.1, () => {
        // One hand is painted as a whole, so two hands never mix.
        const fingers = FINGERS.map((f) => ({ depth: depthOf(f.map((i) => hand + i)), points: f.map((i) => now[hand + i]) }));
        const all = [{ depth: deep, paint: drawPalm }, ...fingers.map((f) => ({ depth: f.depth, paint: () => (ribbon(f.points, SKIN, finger, finger * 0.8, finger * 0.25, SHADE), nail(f.points)) }))];
        for (const part of all.sort((a, b) => b.depth - a.depth)) part.paint();
      });
    }
    // Far parts first.
    for (const part of parts.sort((a, b) => b.depth - a.depth)) part.paint();
  }

  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    wanted = turn; // hold it where it is now
    drag = [event.clientX, event.clientY, turn, tilt];
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!drag) return;
    wanted = side(drag[2] - (event.clientX - drag[0]) / 160);
    tilt = Math.max(-0.25, Math.min(0.5, drag[3] + (event.clientY - drag[1]) / 220));
  });
  for (const kind of ['pointerup', 'pointercancel']) canvas.addEventListener(kind, () => (drag = null));
  canvas.addEventListener('keydown', (event) => {
    const by = { ArrowLeft: 0.3, ArrowRight: -0.3 }[event.key];
    if (!by) return;
    event.preventDefault();
    wanted = side(wanted + by);
  });

  return {
    show(next) {
      skeleton = next;
      last = '';
      rest = null;
      if (next) {
        const flat = [...Array(120).keys()].map((i) => faceOf(pointsAt(next, ((i + 0.5) / 120) * (next.frames / next.fps)))).filter(Boolean);
        const mid = (name) => flat.map((f) => f[name]).sort((a, b) => a - b)[Math.floor(flat.length / 2)];
        if (flat.length) rest = Object.fromEntries(Object.keys(flat[0]).map((name) => [name, mid(name)]));
      }
      if (!open) {
        open = true;
        requestAnimationFrame(draw);
      }
    },
    hide() {
      open = false;
    },
  };
}
