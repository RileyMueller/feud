#!/usr/bin/env node
// Builds data/questions.json from the two GitHub question sources.
//   npm run import            uses cached downloads in data/sources/ (downloads if missing)
//   npm run import:refresh    re-downloads everything
// Your edits (data/overrides.json) are never touched: they're applied on top at runtime.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const CACHE = path.join(DATA, 'sources');
const REFRESH = process.argv.includes('--refresh');

const SOURCES = {
  macevelly: {
    url: 'https://raw.githubusercontent.com/MacEvelly/Family_Feud/master/public/data/FamilyFeud_Questions.json',
    file: 'macevelly.json',
  },
  pqTrain: { url: 'https://raw.githubusercontent.com/iesl/protoqa-data/master/data/train/train.jsonl', file: 'protoqa-train.jsonl' },
  pqDev: { url: 'https://raw.githubusercontent.com/iesl/protoqa-data/master/data/dev/dev.scraped.jsonl', file: 'protoqa-dev-scraped.jsonl' },
  pqCrowd: { url: 'https://raw.githubusercontent.com/iesl/protoqa-data/master/data/dev/dev.crowdsourced.jsonl', file: 'protoqa-dev-crowdsourced.jsonl' },
};

async function load(key) {
  const { url, file } = SOURCES[key];
  const p = path.join(CACHE, file);
  if (REFRESH || !fs.existsSync(p)) {
    process.stdout.write(`Downloading ${url} ... `);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
    const text = await res.text();
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(p, text);
    console.log(`${(text.length / 1024).toFixed(0)} KB`);
  }
  return fs.readFileSync(p, 'utf8');
}
const jsonl = (text) => text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));

// ---------- text cleanup ----------
const SMALL = new Set('a an the of in on at to for and or but with from by as vs'.split(' '));
const ACRONYMS = new Set(('tv id atm usa us uk dvd cd pc nfl nba mlb nhl abc cbs nbc mtv cnn fbi cia irs dmv er icu ok sat suv rv bbq mri ups ' +
  'dj vcr gps ipod iphone hbo espn ufo ymca ceo cpr dna emt pta pe mba md phd lsd aa aaa bmw vw gm jfk fdr').split(' '));
const CONTRACTIONS = {
  youre: "you're", dont: "don't", cant: "can't", wont: "won't", didnt: "didn't", doesnt: "doesn't", isnt: "isn't",
  wouldnt: "wouldn't", couldnt: "couldn't", shouldnt: "shouldn't", theyre: "they're", thats: "that's", whats: "what's",
  wasnt: "wasn't", arent: "aren't", havent: "haven't", hasnt: "hasn't", youve: "you've", youll: "you'll", youd: "you'd",
  im: "I'm", ive: "I've", theres: "there's", shes: "she's", werent: "weren't", theyve: "they've", theyll: "they'll",
  santas: "Santa's", someones: "someone's", childs: "child's", womans: "woman's", mans: "man's",
};
const ALWAYS_CAP = ('I Christmas Santa Easter Halloween Thanksgiving Valentine Valentine\'s Hanukkah God Jesus Bible America American Americans ' +
  'Mom Dad January February March April May June July August September October November December Monday Tuesday Wednesday ' +
  'Thursday Friday Saturday Sunday English French Italian Mexican Chinese Japanese German Spanish Irish Canadian Texas California ' +
  'Florida Hawaii Vegas Las New York Paris London Egypt Disney Disneyland Barbie Superman Batman Elvis Olympics Internet Facebook').split(' ');

function wordCaseMap(...corpora) {
  // Learn which words are proper nouns from text that is NOT written In Title Case:
  // a word counts as proper if it's capitalized mid-sentence more often than not.
  const up = new Map(), low = new Map();
  for (const s of corpora.flat()) {
    if (isTitleCase(s)) continue;
    const words = s.match(/[A-Za-z][A-Za-z']*/g) || [];
    words.slice(1).forEach((w) => {
      const k = w.toLowerCase();
      if (/^[A-Z]/.test(w)) up.set(k, (up.get(k) || 0) + 1);
      else low.set(k, (low.get(k) || 0) + 1);
    });
  }
  const map = new Map();
  for (const [k, n] of up) if (n >= 2 && n > (low.get(k) || 0) * 2) map.set(k, k[0].toUpperCase() + k.slice(1));
  for (const w of ALWAYS_CAP) map.set(w.toLowerCase(), w);
  // Words that are commonly capitalized in this data only because they start a clause:
  for (const w of ['name', 'tell', 'what', 'besides', 'other', 'which', 'if', 'we', 'when', 'give', 'in', 'past', 'how', 'mom', 'dad'])
    if (!ALWAYS_CAP.includes(w[0].toUpperCase() + w.slice(1))) map.delete(w);
  return map;
}

function isTitleCase(s) {
  const words = (s.match(/[A-Za-z][A-Za-z']*/g) || []).slice(1).filter((w) => w.length > 3);
  if (words.length < 3) return false;
  return words.filter((w) => /^[A-Z]/.test(w)).length / words.length >= 0.6;
}

function cleanQuestion(raw, caseMap) {
  let s = raw.replace(/\s+/g, ' ').trim();
  const tags = [];
  if (/\(numeric only\)/i.test(s)) { s = s.replace(/\s*\(numeric only\)\s*/ig, ' ').trim(); tags.push('numeric'); }
  s = s.replace(/^ame\b/i, 'Name').replace(/^ell me\b/i, 'Tell me');
  if (isTitleCase(s)) {
    let first = true;
    s = s.replace(/[A-Za-z][A-Za-z']*/g, (w) => {
      const k = w.toLowerCase();
      const out = first ? w[0].toUpperCase() + w.slice(1).toLowerCase() : (caseMap.get(k) || (ACRONYMS.has(k) && w === w.toUpperCase() ? w : k));
      first = false;
      return out;
    });
  }
  s = s.replace(/[A-Za-z]+/g, (w) => {
    const fix = CONTRACTIONS[w.toLowerCase()];
    if (!fix) return w;
    return /^[A-Z]/.test(w) && fix !== "I'm" && fix !== "I've" ? fix[0].toUpperCase() + fix.slice(1) : fix;
  });
  s = s.replace(/\bi\b/g, 'I').replace(/\s+([?,:!.])/g, '$1').replace(/([.?!])\(/g, '$1 (');
  s = s.replace(/[\s.:;,]+$/, '');
  s = s[0].toUpperCase() + s.slice(1);
  return { text: s, tags };
}

function titleCaseAnswer(a) {
  const s = String(a).replace(/\s+/g, ' ').trim();
  if (/[A-Z]/.test(s)) return s; // already has capitals: trust it
  let i = 0;
  return s.replace(/[a-z0-9][a-z0-9'&.]*/gi, (w) => {
    const first = i++ === 0;
    const k = w.toLowerCase();
    if (ACRONYMS.has(k.replace(/\.$/, ''))) return w.toUpperCase();
    if (!first && SMALL.has(k)) return k;
    const fix = CONTRACTIONS[k];
    const base = fix && fix !== "I'm" ? fix : w;
    return base[0].toUpperCase() + base.slice(1);
  }).replace(/\/(\w)/g, (m, c) => '/' + c.toUpperCase());
}

const normKey = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 10);

function finishAnswers(list) {
  // list: [{text, points, aliases?}] -> merge dupes, drop zero, sort desc
  const byKey = new Map();
  for (const a of list) {
    const text = titleCaseAnswer(a.text);
    const pts = Math.round(Number(a.points));
    if (!text || !(pts > 0)) continue;
    const k = normKey(text);
    if (byKey.has(k)) byKey.get(k).points += pts;
    else byKey.set(k, { text, points: pts, ...(a.aliases?.length ? { aliases: a.aliases } : {}) });
  }
  return [...byKey.values()].sort((x, y) => y.points - x.points);
}

function autoTag(q, rules) {
  const tags = new Set(q.tags);
  const qText = q.question;
  const aText = q.answers.map((a) => a.text).join(' | ');
  for (const [tag, pats] of Object.entries(rules.rules)) {
    const re = new RegExp(`\\b(${pats.join('|')})\\b`, 'i');
    if (re.test(qText) || (rules.answersToo.includes(tag) && re.test(aText))) tags.add(tag);
  }
  if (q.answers.length && q.answers.every((a) => /^\d+(\.\d+)?$/.test(a.text))) tags.add('numeric');
  return [...tags].sort();
}

// ---------- build ----------
const mac = JSON.parse(await load('macevelly'));
const pqRows = [...jsonl(await load('pqTrain')), ...jsonl(await load('pqDev'))];
const crowdRows = jsonl(await load('pqCrowd'));
const rules = JSON.parse(fs.readFileSync(path.join(DATA, 'autotags.json'), 'utf8'));

const caseMap = wordCaseMap(Object.keys(mac), Object.values(mac).flatMap((v) => v.map((a) => a[0])), pqRows.map((r) => r.question.original));

const out = [];
const seen = new Map();
const stats = { macevelly: 0, protoqa: 0, 'protoqa-crowd': 0, duplicates: 0, tooFewAnswers: 0 };
function add(q) {
  if (q.answers.length < 2) { stats.tooFewAnswers++; return; }
  const k = normKey(q.question);
  if (seen.has(k)) { stats.duplicates++; return; }
  seen.set(k, q.id);
  q.tags = autoTag(q, rules);
  out.push(q);
  stats[q.source]++;
}

// MacEvelly first (cleanest text wins duplicates)
for (const [question, answers] of Object.entries(mac)) {
  const { text, tags } = cleanQuestion(question, caseMap);
  add({ id: 'mf-' + hash(normKey(question)), source: 'macevelly', question: text, answers: finishAnswers(answers.map(([t, p]) => ({ text: t, points: p }))), tags });
}
// ProtoQA crowdsourced: name each answer cluster after its most common raw answer
for (const r of crowdRows) {
  const raw = r.answers.raw || {};
  const answers = Object.values(r.answers.clusters).map((c) => {
    const members = [...c.answers].sort((a, b) => (raw[b] || 0) - (raw[a] || 0));
    return { text: members[0], points: c.count, aliases: members.slice(1, 8).map(titleCaseAnswer) };
  });
  const { text, tags } = cleanQuestion(r.question.original, caseMap);
  add({ id: 'pq-' + r.metadata.id, source: 'protoqa-crowd', question: text, answers: finishAnswers(answers), tags });
}
// ProtoQA scraped
for (const r of pqRows) {
  const answers = Object.values(r.answers.clusters).map((c) => ({ text: c.answers[0], points: c.count }));
  const { text, tags } = cleanQuestion(r.question.original, caseMap);
  add({ id: 'pq-' + r.metadata.id, source: 'protoqa', question: text, answers: finishAnswers(answers), tags });
}

const doc = {
  generatedAt: new Date().toISOString(),
  sources: [
    { id: 'macevelly', name: 'MacEvelly/Family_Feud', url: 'https://github.com/MacEvelly/Family_Feud' },
    { id: 'protoqa', name: 'ProtoQA (scraped)', url: 'https://github.com/iesl/protoqa-data', license: 'CC BY 4.0' },
    { id: 'protoqa-crowd', name: 'ProtoQA (crowdsourced)', url: 'https://github.com/iesl/protoqa-data', license: 'CC BY 4.0' },
  ],
  count: out.length,
};
// one question per line keeps the file diff-friendly
const body = `{"meta":${JSON.stringify(doc)},\n"questions":[\n${out.map((q) => JSON.stringify(q)).join(',\n')}\n]}\n`;
fs.writeFileSync(path.join(DATA, 'questions.json'), body);

const tagCounts = {};
out.forEach((q) => q.tags.forEach((t) => (tagCounts[t] = (tagCounts[t] || 0) + 1)));
console.log(`Wrote ${out.length} questions to data/questions.json`);
console.log(stats);
console.log('Auto tags:', tagCounts);
