import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pointsAt, readSkeleton } from '../public/skeleton.js';

function file(frames) {
  const points = frames[0].length;
  const buffer = new ArrayBuffer(16 + points * frames.length * 6);
  const head = new DataView(buffer);
  head.setUint32(0, 0x53505431);
  head.setFloat32(4, points, true);
  head.setFloat32(8, 10, true);
  head.setUint32(12, frames.length, true);
  new Int16Array(buffer, 16).set(frames.flat(2));
  return buffer;
}
const NONE = [-32768, -32768, -32768];

test('points move between two measured frames', () => {
  const s = readSkeleton(file([[[0, 0, 0]], [[1000, 2000, -1000]]]));
  assert.deepEqual(pointsAt(s, 0.05), [[0.5, 1, -0.5]]);
  assert.deepEqual(pointsAt(s, 99), [[1, 2, -1]]);
});
test('a hand that was not seen is not drawn', () => {
  const s = readSkeleton(file([[[0, 0, 0], NONE], [[0, 0, 0], NONE]]));
  assert.deepEqual(pointsAt(s, 0.05), [[0, 0, 0], null]);
});
test('a wrong file is refused', () => {
  assert.throws(() => readSkeleton(new ArrayBuffer(40)));
  assert.throws(() => readSkeleton(new ArrayBuffer(3)));
});
