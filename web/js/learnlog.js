// Learning history for the dashboard: what was learned, how answers went, handwriting scores,
// and time spent. Stored on this device only.
import { store } from './store.js';
import { uid } from './util.js';

const TKEY = 'inkwell.time';   // { 'YYYY-MM-DD': seconds }
const SKEY = 'inkwell.stars';

export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const norm = t => String(t || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export const learnlog = {
  // kind: 'lesson' | 'answer' | 'handwriting'
  add(entry) {
    return store.addLog({ id: uid(), at: Date.now(), ...entry }).catch(e => console.warn('log failed', e));
  },
  list: () => store.listLog().then(l => l.sort((a, b) => a.at - b.at)).catch(() => []),

  addTime(seconds) {
    const t = this.times();
    const k = dayKey();
    t[k] = (t[k] || 0) + seconds;
    localStorage.setItem(TKEY, JSON.stringify(t));
  },
  times() { try { return JSON.parse(localStorage.getItem(TKEY) || '{}'); } catch { return {}; } },

  stars() { return +localStorage.getItem(SKEY) || 0; },
  addStar() { const n = this.stars() + 1; localStorage.setItem(SKEY, String(n)); return n; },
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
    t.level = !t.attempts ? 'New' : t.mastery >= 0.85 && t.attempts >= 2 ? 'Mastered' : t.mastery >= 0.6 ? 'Good' : 'Learning';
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
