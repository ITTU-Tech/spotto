import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isUrgent, search } from '../public/search.js';

const library = JSON.parse(readFileSync(new URL('../data/library.json', import.meta.url), 'utf8'));
const videos = library.videos ?? library;

test('emergency questions show the emergency notice', () => {
  for (const q of ['my baby is choking', 'My kid swallowed medicine', "he can't breathe", 'signs of a stroke', 'seizure']) assert.ok(isUrgent(q), q);
  for (const q of ['Should kids watch the news?', 'food poisoning symptoms', 'How do I wash my hands?', 'is raw milk safe']) assert.ok(!isUrgent(q), q);
});

test('a symptom alone is never offered as an answer', () => {
  for (const q of ['my child has a fever', 'is my child dehydrated']) assert.ok(!search(videos, q)[0]?.exact, q);
});

test('small words like properly do not hide the answer', () => {
  assert.ok(search(videos, 'how to wash my hands properly')[0].exact);
});
