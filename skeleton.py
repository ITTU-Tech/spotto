"""Follows the signer in a library video with MediaPipe Holistic and saves the 3D points for the page.
Run: mediapipe-env python skeleton.py <video id> [start seconds] [length] [out folder]
File: 'SPT1', points per frame, frames per second, frames, then x y z as int16 (thousandths of shoulder widths).
A missing hand is -32768. Nothing is invented: a gap of up to 0.2 s is bridged, a longer one stays empty."""
import json, os, struct, sys
import numpy as np, cv2, mediapipe as mp
from mediapipe.tasks import python as mt
from mediapipe.tasks.python import vision as mv
HERE = os.path.dirname(os.path.abspath(__file__))
name = sys.argv[1]; start = float(sys.argv[2]) if len(sys.argv) > 2 else 0; length = float(sys.argv[3]) if len(sys.argv) > 3 else 1e9
out = sys.argv[4] if len(sys.argv) > 4 else os.path.join(HERE, 'public', 'skeleton')
BODY = [11, 12, 13, 14, 15, 16, 23, 24]
OVAL = [10, 297, 284, 389, 454, 361, 397, 379, 152, 150, 172, 132, 234, 162, 54, 67]
BROWS = [70, 105, 107, 336, 334, 300]
EYES = [33, 159, 133, 145, 362, 386, 263, 374]
LIPS = [61, 39, 0, 269, 291, 405, 17, 181]
FACE = OVAL + BROWS + EYES + LIPS + [1]
N = len(BODY) + 42 + len(FACE)
cap = cv2.VideoCapture(os.path.join(HERE, 'public', 'videos', name + '.mp4')); fps = cap.get(5); cap.set(0, start * 1000)
opts = mv.HolisticLandmarkerOptions(base_options=mt.BaseOptions(model_asset_path=os.path.expanduser('~/mediapipe-env/models/holistic.task')), running_mode=mv.RunningMode.VIDEO)
rows = []; seen = [0, 0, 0]
with mv.HolisticLandmarker.create_from_options(opts) as model:
    i = 0
    while i < length * fps:
        ok, frame = cap.read()
        if not ok: break
        h, w = frame.shape[:2]
        r = model.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)), int(i * 1000 / fps))
        row = np.full((N, 3), np.nan)
        get = lambda pts: np.array([[p.x * w, p.y * h, p.z * w] for p in pts])
        first = lambda v: v[0] if v and isinstance(v[0], list) else v
        pose = first(r.pose_landmarks); left = first(r.left_hand_landmarks); right = first(r.right_hand_landmarks); face = first(r.face_landmarks)
        if pose:
            p = get(pose); mid = (p[11] + p[12]) / 2; size = max(1, np.hypot(*(p[11] - p[12])[:2]))
            p[:, 2] *= .27  # the body depth of the model is much too deep
            row[:8] = p[BODY]; seen[0] += 1
            for k, (hand, wrist) in enumerate(((left, 15), (right, 16))):
                if hand:
                    a = get(hand); a[:, 2] += p[wrist][2]; row[8 + 21 * k:29 + 21 * k] = a; row[4 + k] = a[0]; seen[1 + k] += 1
            if face:
                f = get(face); f[:, 2] += p[0][2] - f[1][2]; row[50:] = f[FACE]
            mid[2] = (p[11][2] + p[12][2]) / 2
            row = np.concatenate([(row - [mid[0], mid[1], mid[2]]), [[size, 0, 0]]])
        else: row = np.full((N + 1, 3), np.nan)
        rows.append(row); i += 1
a = np.array(rows); size = np.nanmedian(a[:, -1, 0]); a = a[:, :-1] / size
# Bridge short gaps, then calm the shaking with a small centred average (no delay).
for j in range(N):
    good = np.isfinite(a[:, j, 0]); idx = np.flatnonzero(good)
    if len(idx) < 2: continue
    t = np.arange(len(a)); nxt = np.searchsorted(idx, t).clip(0, len(idx) - 1); prv = (nxt - 1).clip(0)
    fill = ~good & (idx[nxt] - idx[prv] <= max(2, fps * .2)) & (t > idx[0]) & (t < idx[-1])
    for c in range(3): a[fill, j, c] = np.interp(t[fill], idx, a[idx, j, c])
k = np.array([1, 2, 1.]) if N else None
def smooth(x, k):
    m = np.isfinite(x); y = np.where(m, x, 0); r = len(k) // 2
    s = sum(k[d + r] * np.roll(y, d, 0) for d in range(-r, r + 1)); n = sum(k[d + r] * np.roll(m, d, 0) for d in range(-r, r + 1))
    return np.where(m, s / np.maximum(n, 1e-9), np.nan)
b = a.copy(); b[..., :2] = smooth(a[..., :2], k); b[..., 2] = smooth(a[..., 2], np.array([1, 2, 3, 4, 3, 2, 1.]))
step = 2 if fps > 24 else 1; b = b[::step]  # 15 a second; the page draws the way between them
os.makedirs(out, exist_ok=True)
v = np.where(np.isfinite(b), np.clip(np.round(b * 1000), -32000, 32000), -32768).astype('<i2')
open(os.path.join(out, name + '.bin'), 'wb').write(b'SPT1' + struct.pack('<ffI', N, fps / step, len(v)) + v.tobytes())
print(json.dumps(dict(id=name, frames=i, fps=round(fps, 2), points=N, body=round(seen[0] / i, 3), left=round(seen[1] / i, 3), right=round(seen[2] / i, 3), gaps=[round(float(np.mean(~np.isfinite(b[:, q, 0]))), 3) for q in (8, 29, 50)], mb=round(v.nbytes / 1e6, 2))))
