"""Corrects the measured points: one hand counted twice, fingers bent backwards and single jumps are taken out.
A short gap (0.5 s) is bridged between good points, a longer one stays empty. Run: python clean.py <raw folder> <out folder>"""
import glob, os, struct, sys
import numpy as np
L, R = slice(8, 29), slice(29, 50)
unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
def runs(m):
    e = np.flatnonzero(np.diff(np.r_[0, m.astype(int), 0])); return list(zip(e[::2], e[1::2]))
for f in sorted(glob.glob(sys.argv[1] + '/*.bin')):
    b = open(f, 'rb').read(); n, fps, c = struct.unpack('<ffI', b[4:16])
    a = np.frombuffer(b, '<i2', offset=16).reshape(c, int(n), 3).astype(float); a[a == -32768] = np.nan; a /= 1000
    drop = {0: np.zeros(c, bool), 1: np.zeros(c, bool)}; hands = (L, R)
    # 1. The same hand twice: keep it on the arm where it was before. The hands touch then, so the other one stays beside it.
    touching = np.zeros(c, bool)
    same = np.nan_to_num(np.nanmean(np.linalg.norm((a[:, L] - a[:, R])[..., :2], axis=-1), 1), nan=9) < .085
    twice = 0
    for s, e in runs(same):
        s0, e1 = max(0, s - 1), min(c, e + 1)
        jump = []
        for h in hands:
            before = a[max(0, s - 8):max(1, s - 2), h, :2]; after = a[min(c - 1, e + 2):min(c, e + 8), h, :2]; here = np.nanmean(a[s:e, h, :2], (0, 1))
            d = [np.linalg.norm(np.nanmean(x, (0, 1)) - here) for x in (before, after) if np.isfinite(x).any()]
            jump.append(np.mean(d) if d else 9)
        w = int(np.argmax(jump)); drop[w][s0:e1] = True; touching[s0:e1] = True; twice += e - s
    bent = spikes = 0
    for k, h in enumerate(hands):
        p = a[:, h]; size = np.linalg.norm(p[:, 9] - p[:, 0], axis=1)
        normal = unit(np.cross(p[:, 5] - p[:, 0], p[:, 17] - p[:, 0]))
        curl = (1 if k else -1) * np.sum((p[:, [8, 12, 16, 20]].mean(1) - p[:, [5, 9, 13, 17]].mean(1)) * normal, 1) / size
        # 2. Fingers cannot bend towards the back of the hand.
        for s, e in runs(np.nan_to_num(curl) < -.3):
            if e - s <= fps * .5: drop[k][s:e] = True; bent += e - s
        # 3. A hand that jumps away for one or two pictures and comes back.
        m = p[..., :2].mean(1)
        for g in (2, 3):
            far = lambda x, y: np.linalg.norm(m[x] - m[y], axis=1)
            i = np.arange(1, c - g); hit = (far(i - 1, i) > .3) & (far(i - 1 + g, i) > .3) & (far(i - 1, i - 1 + g) < .15)
            for q in i[hit]: drop[k][q:q + g - 1] = True; spikes += g - 1
    for k, h in enumerate(hands):
        a[drop[k], h] = np.nan; a[drop[k], 4 + k] = np.nan
        good = np.flatnonzero(np.isfinite(a[:, h.start, 0]))
        for s, e in zip(good[:-1], good[1:]):
            if 1 < e - s <= fps * .5 + 1:
                t = ((np.arange(s + 1, e) - s) / (e - s))[:, None, None]; t = t * t * (3 - 2 * t)
                a[s + 1:e, h] = a[s, h] * (1 - t) + a[e, h] * t
                other = hands[1 - k]
                if touching[s + 1:e].any() and np.isfinite(a[s:e + 1, other, 0]).all():
                    # Same shape, but it follows the hand it touches instead of a straight line through the air.
                    gap = a[s:e + 1, h].mean(1) - a[s:e + 1, other].mean(1); ends = np.r_[gap[0][None], gap[-1][None]]
                    way = (ends[0] * (1 - t[:, 0]) + ends[1] * t[:, 0]); far = np.linalg.norm(way, axis=1, keepdims=True)
                    edge = np.minimum(np.arange(1, e - s), np.arange(e - s - 1, 0, -1))[:, None]
                    want = way * np.minimum(1, (.13 + np.maximum(0, far - .13) * np.maximum(0, 1 - edge / 2)) / np.maximum(far, 1e-9))
                    a[s + 1:e, h] += (want - gap[1:-1])[:, None]
        seen = np.isfinite(a[:, h.start, 0]); a[seen, 4 + k] = a[seen, h.start]  # the arm always ends at its hand
        w = np.flatnonzero(np.isfinite(a[:, 4 + k, 0]))
        for q in range(3): a[:, 4 + k, q] = np.interp(np.arange(c), w, a[w, 4 + k, q])
    # The head sits over the shoulders, not far in front of them (seen from the side).
    front = a[:, 50:66, 2].mean(1); a[:, 50:, 2] += (np.clip(front, -.12, .05) - front)[:, None]
    v = np.where(np.isfinite(a), np.clip(np.round(a * 1000), -32000, 32000), -32768).astype('<i2')
    open(os.path.join(sys.argv[2], os.path.basename(f)), 'wb').write(b[:16] + v.tobytes())
    print(f'{os.path.basename(f)[:-4]:24} twice {twice/c:.3f} bent {bent/c:.3f} jumps {spikes} | hand missing before/after', [f'{np.mean(b0):.3f}' for b0 in ()], [round(float(np.mean(~np.isfinite(a[:, h.start, 0]))), 3) for h in hands])
