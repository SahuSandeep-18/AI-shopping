import fs from "fs";
import pg from "pg";

const args = process.argv.slice(2);
const dry = args.includes("--dry"); // preview only, nothing is written to the database
const file = args.find((a) => !a.startsWith("--")) ?? "faqs.md";

// remove markdown noise: backslashes, **bold**, ### headings, extra spaces
const clean = (s) =>
  s
    .replace(/\\([.()\-_*#!:?\[\]])/g, "$1")
    .replace(/\*\*/g, "")
    .replace(/(^|\s)#{1,6}\s+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);

const slugToTitle = (s) => s.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const urlOf = (l) =>
  l.replace(/\\/g, "").trim().match(/^\[?<?(https?:\/\/[^\s\]>)]+)>?\]?(?:\([^)]*\))?$/)?.[1] ?? null;
const numbered = (l) => /^\s*(#+\s*)?(\*\*)?\d+\\?[.)]\s+\S/.test(l);
const stripNum = (l) => l.replace(/^\s*(#+\s*)?(\*\*)?\d+\\?[.)]\s*/, "");
const isAns = (l) => /^\s*(#+\s*)?(\*\*)?Ans(wer)?\s*:/i.test(l);
const stripAns = (l) => l.replace(/^\s*(#+\s*)?(\*\*)?Ans(wer)?\s*:\s*(\*\*)?/i, "");
const QWORD = /^(what|how|why|when|where|which|who|can|could|do|does|did|is|are|was|will|would|should|may|am)\b/i;
const looksQuestion = (t) => t.endsWith("?") && t.length >= 8 && t.length <= 250;
const endsLikeTitle = (t) => t.length > 0 && t.length <= 70 && !/[.?!:;,]$/.test(t);
const nextNonEmpty = (i) => {
  for (let j = i + 1; j < lines.length; j++) if (lines[j].trim()) return lines[j];
  return null;
};
const collectionOf = (u) => u?.match(/collections\/([a-z0-9-]+)/i)?.[1]?.toLowerCase() ?? null;

const faqs = [];
let category = "General";
let collection = null;
let expectTitle = false; // true right after a collection URL: the next short line is the category title
let cur = null;

const startFaq = (q) => {
  cur = { category, collection, question: q, answer: "" };
  faqs.push(cur);
  expectTitle = false;
};

for (let i = 0; i < lines.length; i++) {
  const raw = lines[i];
  if (!raw.trim()) continue;

  // a line with only a collection URL starts a new group
  const h = collectionOf(urlOf(raw));
  if (h) {
    collection = h;
    category = slugToTitle(h);
    expectTitle = true;
    cur = null;
    continue;
  }

  // "Ans: ..." line
  if (isAns(raw)) {
    if (cur) cur.answer = clean(stripAns(raw));
    continue;
  }

  const num = numbered(raw);
  const t = clean(num ? stripNum(raw) : raw);

  // question: ends with "?" (numbered or not), or a numbered line that starts like a question
  if (looksQuestion(t) || (num && QWORD.test(t) && t.length <= 200)) {
    startFaq(t);
    continue;
  }

  // question and answer on the same line: "What is X? It is ..."
  if (!num && (!cur || cur.answer)) {
    const m = t.match(/^(.{8,250}?\?)\s+(\S.{20,})$/);
    if (m && QWORD.test(m[1])) {
      startFaq(m[1]);
      cur.answer = m[2];
      continue;
    }
  }

  // plain text with no open FAQ (or right after a URL): a short line is the category title
  if (!cur || expectTitle) {
    if (endsLikeTitle(t)) {
      category = t;
      if (!expectTitle) collection = null; // a new group without a URL has no collection
      expectTitle = false;
      cur = null;
    }
    continue;
  }

  // first line after the question is the answer
  if (!cur.answer) {
    cur.answer = t;
    continue;
  }

  // a short line right before a question or URL is a new category title
  const next = nextNonEmpty(i);
  if (endsLikeTitle(t) && next) {
    const nt = clean(numbered(next) ? stripNum(next) : next);
    if (looksQuestion(nt) || collectionOf(urlOf(next))) {
      category = t;
      collection = null;
      cur = null;
      continue;
    }
  }

  // otherwise the answer continues
  if (cur.answer.length < 3000) cur.answer += " " + t;
}

// ----- preview -----
if (dry) {
  const byCat = {};
  for (const f of faqs) byCat[f.category] = (byCat[f.category] ?? 0) + 1;
  console.table(
    faqs.slice(0, 15).map((f) => ({
      category: f.category.slice(0, 30),
      collection: f.collection,
      question: f.question.slice(0, 55),
      answer: f.answer.slice(0, 40),
      aLen: f.answer.length,
    })),
  );
  console.log(`Parsed ${faqs.length} FAQs in ${Object.keys(byCat).length} categories.`);
  console.log(
    `Without answer: ${faqs.filter((f) => !f.answer).length} | answer over 3000: ${faqs.filter((f) => f.answer.length > 3000).length}`,
  );
  process.exit(0);
}

// ----- import -----
const counts = new Map();
for (const f of faqs) counts.set(f.question.toLowerCase(), (counts.get(f.question.toLowerCase()) ?? 0) + 1);

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
let added = 0;
const skipped = [];
const seenGeneric = new Set();

for (const f of faqs) {
  const key = f.question.toLowerCase();
  if (f.question.length < 8 || f.question.length > 250 || f.answer.length < 10 || f.answer.length > 3000) {
    skipped.push(`${f.question.slice(0, 70)}... (q ${f.question.length}, a ${f.answer.length})`);
    continue;
  }

  let cat = f.category;
  let coll = f.collection;
  if (counts.get(key) >= 3) {
    // the same question in 3+ groups is generic: keep it once, under General, without a collection
    if (seenGeneric.has(key)) continue;
    seenGeneric.add(key);
    cat = "General";
    coll = null;
  }

  const fromLink = collectionOf(f.answer);
  const sub = f.answer.match(/shop_by_category=([^)&\s]+)/)?.[1];
  const query = sub ? decodeURIComponent(sub.replace(/\+/g, " ")).trim().toLowerCase() : null;

  const r = await pool.query(
    `INSERT INTO faqs (category, question, answer, collection, search_query, status, source)
     VALUES ($1, $2, $3, $4, $5, 'approved', 'import')
     ON CONFLICT (md5(lower(question))) DO NOTHING`,
    [cat, f.question, f.answer, coll ?? fromLink, query],
  );
  added += r.rowCount ?? 0;
}

console.log(`Found ${faqs.length} FAQs, added ${added}, skipped ${skipped.length}.`);
if (skipped.length) console.log("Skipped (check these in the doc):\n- " + skipped.join("\n- "));
await pool.end();