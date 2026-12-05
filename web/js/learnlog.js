// Learning history for the dashboard: what was learned, how answers went, handwriting scores,
// and time spent. Stored on this device only.
import { store } from './store.js';
import { uid } from './util.js';
import { changed } from './profile.js';

const TKEY = 'inkwell.time';   // { 'YYYY-MM-DD': seconds }
const SKEY = 'inkwell.stars';

export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const norm = t => String(t || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export const learnlog = {
  // kind: 'lesson' | 'answer' | 'handwriting'
  add(entry) {
    const e = { id: uid(), at: Date.now(), ...entry };
    changed('log', { entry: e });
    return store.addLog(e).catch(err => console.warn('log failed', err));
  },
  list: () => store.listLog().then(l => l.sort((a, b) => a.at - b.at)).catch(() => []),

  addTime(seconds) {
    const t = this.times();
    const k = dayKey();
    t[k] = (t[k] || 0) + seconds;
    localStorage.setItem(TKEY, JSON.stringify(t));
    changed('time');
  },
  times() { try { return JSON.parse(localStorage.getItem(TKEY) || '{}'); } catch { return {}; } },

  stars() { return +localStorage.getItem(SKEY) || 0; },
  addStar() { const n = this.stars() + 1; localStorage.setItem(SKEY, String(n)); changed('stars'); return n; },
};

// Turns the raw log into what the dashboard shows.
export async function summary() {
  const log = await learnlog.list();
  const times = learnlog.times();
  const today = dayKey();
  const days = [];
  for (let i = 13; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); const k = dayKey(d); days.push({ key: k, date: d, minutes: Math.round((times[k] || 0) / 60) }); }
  const weekSecs = days.slice(-7).reduce((a, d) => a + (times[d.key] || 0), 0);
  const totalSecs = Object.values(times).reduce((a, b) => a + b, 0);

  // Streak: consecutive days (ending today or yesterday) with any learning.
  const active = new Set([...Object.keys(times).filter(k => times[k] >= 30), ...log.map(e => dayKey(new Date(e.at)))]);
  let streak = 0;
  const d = new Date();
  if (!active.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (active.has(dayKey(d))) { streak++; d.setDate(d.getDate() - 1); }

  // Topics with proficiency from the learner's answers.
  const topics = new Map();
  const topicFor = e => {
    const key = norm(e.topic);
    if (!key) return null;
    if (!key || e.subject === 'Review' || key === 'review') return null; // review sessions aren't topics
    if (!topics.has(key)) topics.set(key, { name: e.topic, subject: e.subject || 'General', first: e.at, last: e.at, lessons: 0, attempts: 0, correct: 0, partly: 0, mistakes: [], next: [], notebookId: e.notebookId, pageId: e.pageId });
    const t = topics.get(key);
    t.last = Math.max(t.last, e.at);
    if (e.subject && t.subject === 'General') t.subject = e.subject;
    return t;
  };
  let answers = 0, right = 0;
  const handwriting = [];
  for (const e of log) {
    if (e.kind === 'lesson') { const t = topicFor(e); if (t) { t.lessons++; if (e.next?.length) t.next = e.next; } }
    else if (e.kind === 'answer') {
      answers++;
      if (e.result === 'correct') right++;
      const t = topicFor(e);
      if (t) {
        t.attempts++;
        if (e.result === 'correct') t.correct++; else if (e.result === 'partly') t.partly++;
        if (e.mistake && !t.mistakes.includes(e.mistake)) t.mistakes.unshift(e.mistake);
      }
    } else if (e.kind === 'handwriting') handwriting.push({ at: e.at, score: e.score, max: e.max || 10 });
  }
  for (const t of topics.values()) {
    t.mastery = t.attempts ? (t.correct + t.partly * 0.5) / t.attempts : 0;
    // A level needs a few answers behind it before it means anything.
    t.level = !t.attempts ? 'New' : t.attempts < 3 ? 'Started' : t.mastery >= 0.85 ? 'Mastered' : t.mastery >= 0.6 ? 'Good' : 'Learning';
  }
  const bySubject = {};
  for (const t of [...topics.values()].sort((a, b) => b.last - a.last)) (bySubject[t.subject] ||= []).push(t);

  return {
    days, todaySecs: times[today] || 0, weekSecs, totalSecs, streak, stars: learnlog.stars(),
    topicCount: topics.size, subjects: bySubject, answers, right, handwriting: handwriting.slice(-12),
    recent: log.slice(-12).reverse(),
  };
}

export function fmtDuration(secs) {
  const m = Math.round(secs / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

// What the AI is told about the learner's record: strengths, struggles with their mistakes, topics to
// revisit, which kinds of explanation led to right answers, and recent "too easy / too hard" taps.
const KIND_NAME = { real: 'real textbook diagrams', sketch: 'labelled drawings', flowchart: 'flowcharts', mindmap: 'mind maps', timeline: 'timelines', table: 'tables', fraction: 'fraction pictures', numberline: 'number lines', groups: 'grouped dots', grid: 'grids', bars: 'bar pictures' };
export async function learnerDigest() {
  const d = await summary();
  const log = await learnlog.list();
  const all = Object.values(d.subjects).flat();
  if (!all.length) return '';
  const names = arr => arr.slice(0, 6).map(t => t.name).join(', ');
  const lines = [];
  const mastered = all.filter(t => t.level === 'Mastered'), good = all.filter(t => t.level === 'Good');
  const weak = all.filter(t => t.level === 'Learning' && t.attempts >= 1);
  if (mastered.length) lines.push(`- Mastered: ${names(mastered)}. Build on these; don't re-teach the basics.`);
  if (good.length) lines.push(`- Doing well: ${names(good)}.`);
  if (weak.length) lines.push(`- Finds hard: ${weak.slice(0, 5).map(t => t.name + (t.mistakes.length ? ` (mistakes: ${t.mistakes.slice(0, 2).join('; ')})` : '')).join(', ')}. Go slower here, in smaller steps.`);
  const stale = all.filter(t => t.attempts && t.level !== 'Mastered' && Date.now() - t.last > 7 * 864e5).slice(0, 3);
  if (stale.length) lines.push(`- Not practised for over a week: ${names(stale)}. A quick recap question fits when it connects to the lesson.`);
  const by = {};
  for (const e of log) if (e.kind === 'answer' && Array.isArray(e.kinds)) for (const k of new Set(e.kinds)) {
    const b = (by[k] ||= { n: 0, ok: 0 }); b.n++; b.ok += e.result === 'correct' ? 1 : e.result === 'partly' ? 0.5 : 0;
  }
  const ranked = Object.entries(by).filter(([, b]) => b.n >= 3).map(([k, b]) => ({ k, r: b.ok / b.n, b })).sort((a, b) => b.r - a.r);
  if (ranked.length >= 2) {
    const fmt = x => `${KIND_NAME[x.k] || x.k} (${Math.round(x.b.ok)} of ${x.b.n} right)`;
    const worst = ranked.at(-1);
    lines.push(`- Explanations that led to right answers most: ${ranked.slice(0, 2).map(fmt).join(', ')}${worst.r < 0.6 ? `; least: ${fmt(worst)}` : ''}. Prefer what works when the topic allows.`);
  }
  const fb = log.filter(e => e.kind === 'feedback').slice(-6);
  const count = r => fb.filter(e => e.rating === r).length;
  if (count('easy') >= 3) lines.push('- Recent feedback: often "too easy". Pitch explanations and questions a little higher.');
  else if (count('hard') >= 3) lines.push('- Recent feedback: often "too hard". Use simpler words, smaller steps and more pictures.');
  return lines.length ? 'LEARNING RECORD (from their answers so far; use it to choose what to revise, how deep to go and how to explain):\n' + lines.join('\n') : '';
}
