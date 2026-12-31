// Search over timed English lines. Shared by the page and the tests.

const STOP = new Set(
  'a am an and are as at down still be by can do does for from how i if in is it me my of on or that the this to was what when where which who why will with you your should could would must need get got have has had about there they their them we our us not no dont cant many much any some long make most please tell know time wont talk say properly correctly right way best really just also'.split(' '),
);

export function normalise(text) {
  return String(text).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, '');
}

// Small suffix stripper: "cooking", "cooked" and "cooks" all meet at "cook".
export function stem(word) {
  let w = word;
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && /(ss|sh|ch|x|z)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  if (w.length > 3 && /([b-df-hj-kmnp-rtv-y])\1$/.test(w)) w = w.slice(0, -1);
  if (w.length > 4 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

export function tokens(text) {
  return normalise(text).match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function queryStems(query) {
  const all = tokens(query);
  const useful = all.filter((t) => !STOP.has(t));
  return [...new Set((useful.length ? useful : all).map(stem))];
}

const matches = (q, w) => w === q || (q.length >= 4 && w.startsWith(q));

// Words that mean nearly the same here. A synonym counts a little less than the word itself.
const SYNONYMS = [
  'kid child children youth son daughter teen',
  'baby infant',
  'parent mom dad mother father caregiver',
  'old elderly older senior grandparent',
  'sick ill illness sickness disease infection infected poisoning',
  'die death dead kill fatal deadly',
  'symptom sign fever cramps diarrhea',
  'hot temperature degrees heat fahrenheit',
  'chicken poultry turkey',
  'beef meat hamburger burger steak',
  'raw undercooked unpasteurized',
  'leftover leftovers left leave sitting',
  'frozen freeze',
  'fridge refrigerate refrigerator chill',
  'clean wash soap',
  'counter surface countertop',
  'separate apart',
  'phone telephone call hotline number',
  'email mail',
  'contact call email chat',
  'website site web online www',
  'risk weakened vulnerable affected',
  'danger dangerous',
  'pink color colour',
  'grandma grandpa grandmother grandparent',
  'sad upset cry anxiety worry worried stress stressed anxious scared',
  'calm relax confident',
  'utensil utensils board knife',
  'sleep sleeping bedtime bed',
  'tv television news',
  'power wattage watt',
  'germ germs bacteria bacterium',
  'medicine antibiotics drug doctor',
  'covid coronavirus',
  'exercise exercising',
  'schedule routine',
  'help support',
].map((line) => [...new Set(line.split(' ').map(stem))]);

// A question about one food must not be answered with a line about another one:
// 160°F is right for ground beef and wrong for chicken.
const FOODS = 'chicken poultry turkey duck beef hamburger burger steak pork ham bacon lamb sausage fish seafood salmon shrimp egg milk juice spinach rice'.split(' ').map(stem);

// Asked how hot or how long to cook a food, only a line that gives a cooking temperature is an answer.
const COOKING = 'cook hot temperature degrees heat'.split(' ').map(stem);
const givesHeat = (words) => ['cook', stem('temperature')].every((w) => words.includes(w));

// "My child has a fever" asks what to do. A line that only lists fever as a symptom does not answer that.
const SYMPTOMS = 'fever dehydration dehydrated diarrhea cramps vomiting vomit cough headache rash'.split(' ').map(stem);
const ILLNESS = 'covid coronavirus coli hus campylobacter campylobacteriosis bacteria food poisoning'.split(' ').map(stem);

const URGENT = /\b(chok(e|es|ed|ing)|swallow(ed|s)|overdos\w*|poisoned|stroke|seizures?|unconscious|not breathing|cant breathe|stopped breathing|heart attack|epipen|anaphyla\w*|allergic reaction)\b/;
/** True when the question sounds like an emergency, where a video is the wrong first step. */
export const isUrgent = (query) => URGENT.test(normalise(query));

const SYNONYM = 0.7; // a synonym instead of the word
const TITLE = 0.85; // the word is only in the video's title
const EXACT = 0.64; // from this share on, the best line is offered as an answer, not as related
const KEEP_QUERY = 0.45; // a line must cover this share of the question's weight
const KEEP_BEST = 0.45; // and score this share of the best line

const synonymsOf = (q) => new Set(SYNONYMS.filter((g) => g.includes(q)).flat().filter((w) => w !== q));

function strength(q, synonyms, words) {
  if (words.some((w) => matches(q, w))) return 1;
  return words.some((w) => synonyms.has(w)) ? SYNONYM : 0;
}

/** Returns hits sorted best first: { video, segment, index, found, score, exact }. */
export function search(videos, query) {
  const terms = queryStems(query).map((q) => ({ q, synonyms: synonymsOf(q) }));
  if (!terms.length) return [];
  const phrase = normalise(query).trim();
  const lines = videos.flatMap((video) => {
    const title = tokens(video.title ?? '').map(stem);
    return video.segments.map((segment, index) => {
      const words = tokens(segment.text.replace(/\b(is|are) called\b/gi, '')).map(stem); // "are called" is not a phone call
      return { video, segment, index, words, title };
    });
  });
  // Rare words count more. A word found nowhere still counts, so odd questions find little.
  for (const t of terms) {
    const seen = lines.filter((l) => strength(t.q, t.synonyms, l.words)).length;
    t.weight = Math.log(1 + (lines.length - seen + 0.5) / (seen + 0.5));
  }
  const foods = terms.filter((t) => FOODS.includes(t.q));
  const asksHeat = foods.length > 0 && terms.some((t) => COOKING.includes(t.q));
  const onlySymptom = terms.some((t) => SYMPTOMS.includes(t.q)) && !terms.some((t) => ILLNESS.includes(t.q));
  const direct = !onlySymptom && !isUrgent(query);
  const total = terms.reduce((sum, t) => sum + t.weight, 0);
  const hits = [];
  for (const { video, segment, index, words, title } of lines) {
    if (foods.length && !foods.some((t) => strength(t.q, t.synonyms, words))) continue;
    let inText = 0;
    let inTitle = 0;
    let found = 0;
    for (const t of terms) {
      const s = strength(t.q, t.synonyms, words);
      if (s) {
        inText += s * t.weight;
        found += 1;
      } else inTitle += TITLE * strength(t.q, t.synonyms, title) * t.weight;
    }
    if (!found || (inText + inTitle) / total < KEEP_QUERY) continue;
    let score = (inText + inTitle) / total - Math.min(words.length, 60) / 1000; // short lines win ties
    if (terms.length > 1 && normalise(segment.text).includes(phrase)) score += 0.5;
    if (/\?\s*$/.test(segment.text)) score -= 0.02; // of two equal lines, the one that answers goes first
    if (/\bhow long\b/.test(phrase) && /\b(second|minute|hour|day)s?\b/i.test(segment.text)) score += 0.1;
    if (/^(hello|hi)\b|\bwelcome to\b/i.test(segment.text)) score *= 0.5; // a greeting answers nothing
    hits.push({ video, segment, index, found, score, exact: direct && (inText + inTitle) / total >= EXACT && (!asksHeat || givesHeat(words)) });
  }
  hits.sort((a, b) => b.score - a.score || a.segment.start - b.segment.start);
  return hits.filter((h) => h.score >= hits[0].score * KEEP_BEST);
}

/** Splits text into [{ text, hit }] so the page can mark matches without using innerHTML. */
export function highlight(text, query) {
  const qs = queryStems(query);
  return String(text)
    .split(/([\p{L}\p{N}'’]+)/u)
    .filter(Boolean)
    .map((part) => {
      const [word] = tokens(part);
      return { text: part, hit: Boolean(word) && qs.some((q) => matches(q, stem(word)) || synonymsOf(q).has(stem(word))) };
    });
}

export function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
