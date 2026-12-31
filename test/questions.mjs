// Plain questions, each with the first letters of the line ids that would be a right first result.
// null = no line answers it, so Spotto must say so. Run: node test/questions.mjs
import { readFileSync } from 'node:fs';
import { applyEdits } from '../lines.mjs';
import { search } from '../public/search.js';
const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), 'utf8'));
const { videos } = applyEdits(read('library'), read('edits'));
const SET = [
  ['How long should I cook chicken?', null], ['Temperature for chicken', null], ['How hot should turkey be?', null], ['safe temperature for pork', null], ['Can I eat raw eggs?', null],
  ['How long can food be left out?', '925a19'], ['Leftovers in the fridge', '925a19'], ['Can I leave cooked food out overnight?', '925a19'], ['How fast should I refrigerate food?', '925a19'], ['How long can leftovers stay out?', '925a19'],
  ['How hot should ground beef be?', '7e8a5e'], ['Is it safe to eat a pink burger?', '7e8a5e'], ['Is a pink burger safe to eat?', '7e8a5e'], ['hamburger temperature', '7e8a5e'],
  ['How do I keep raw chicken away from vegetables?', '519267 c32638'], ['Can undercooked chicken make me sick?', '68cb4d'], ['Is raw milk safe?', '68cb4d eed610'], ['Can raw milk make you sick?', '68cb4d eed610'],
  ['My child is not sleeping', 'f1609c f88405 d72d3e'], ['My child is upset', '424bdc 8a11b7 4c81e3'], ['Help my kid calm down', 'c71deb'], ['Should kids watch the news?', '2e51b8'], ['How do I wash my hands?', '211303 2e9dc7 74a0d9 1fd6ed'],
  ['Why does microwave food have cold spots?', '9e81f9'], ['What if the food is still not hot enough?', '97b2af 56f1d7'], ['What is HUS?', 'bf7991 2002f3'], ['Who is most at risk from E. coli?', '3d7449'], ['Symptoms of campylobacter', '20e4c3'], ['Can E. coli damage your kidneys?', '55c070'], ['How many people die from campylobacter?', 'ae4268'],
];
let good = 0;
for (const [question, want] of SET) {
  const hits = search(videos, question);
  const top = hits[0]?.segment;
  const ok = want === null ? !hits[0]?.exact : Boolean(top) && want.split(' ').includes(top.id.slice(4, 10));
  good += ok;
  console.log(ok ? 'ok  ' : 'MISS', hits[0]?.exact ? 'exact  ' : 'related', String(hits.length).padStart(2), question, '|', top?.text.slice(0, 70) ?? 'nothing');
}
console.log(`${good} of ${SET.length}`);
