// Learner profile and memories, stored on this device. Both are added to every AI request so
// answers match the learner's age and level, and adapt over time from feedback and from
// notes the AI itself saves ("memory" parts).
import { uid } from './util.js';

const PKEY = 'inkwell.profile', MKEY = 'inkwell.memories';
const MAX_MEMORIES = 60, DKEY = 'inkwell.memories.deleted';
// Tells the sync code (hosted beta) that the learner's data changed.
export const changed = (what, detail) => { try { window.dispatchEvent(new CustomEvent('inkwell:learner', { detail: { what, ...detail } })); } catch { /* not in a browser */ } };
// A short summary of the learning record (topics, mistakes, what works), refreshed by the app.
let record = '';
export const setRecordDigest = text => { record = text || ''; };

export const LEVELS = [
  ['kids', 'Young learner (age 5–9)'],
  ['middle', 'Middle school (age 10–13)'],
  ['high', 'High school (age 14–17)'],
  ['basics', 'Adult: start from the basics'],
  ['intermediate', 'Adult: some background'],
  ['advanced', 'Advanced / expert'],
];

export function levelForAge(age) {
  age = +age;
  if (!age) return 'basics';
  if (age <= 9) return 'kids';
  if (age <= 13) return 'middle';
  if (age <= 17) return 'high';
  return 'basics';
}

const LEVEL_GUIDE = {
  kids: 'The learner is a young child. Use very simple, short words and short sentences. Explain every step slowly and clearly, one idea at a time. Use a friendly everyday example (toys, food, animals, games). No jargon at all; if a new word is needed, explain it like to a 7-year-old. Be warm and encouraging. Answers can be a bit longer (80-200 words) so nothing is skipped.',
  middle: 'The learner is about 10-13. Use simple language and concrete examples. Define every new term the first time you use it. Walk through the steps in order.',
  high: 'The learner is a high-school student. Use clear language and correct terms, define harder terms, and show the reasoning step by step with one good example.',
  basics: 'The learner is an adult who wants to start from the basics. Assume no prior knowledge of the topic, define terms, build up from fundamentals, and use a real-life example.',
  intermediate: 'The learner is an adult with some background. Skip the very basics, use proper terminology, and focus on how and why things work.',
  advanced: 'The learner is advanced. Be concise and precise, use technical terms freely, and focus on the deeper mechanism, edge cases and trade-offs.',
};

const SHIFT_GUIDE = {
  '-2': 'Recent feedback says answers were too hard: make this one much simpler than the level above suggests.',
  '-1': 'Recent feedback says answers were a little too hard: make this one a bit simpler.',
  '1': 'Recent feedback says answers were a little too easy: go a bit deeper.',
  '2': 'Recent feedback says answers were too easy: go noticeably deeper and faster.',
};

export const STYLES = [
  ['diagrams', 'More diagrams'],
  ['examples', 'Real-life examples'],
  ['steps', 'Step by step'],
  ['short', 'Keep it short'],
  ['questions', 'End with a quick check question'],
];

export const profile = {
  get() {
    try { return JSON.parse(localStorage.getItem(PKEY) || 'null'); } catch { return null; }
  },
  set(p, { silent = false } = {}) {
    if (!silent) p = { ...p, updatedAt: Date.now() };
    localStorage.setItem(PKEY, JSON.stringify(p));
    if (!silent) changed('profile');
  },
  // Feedback nudges the level up or down within -2..+2 and remembers why.
  feedback(kind, topic) {
    const p = this.get() || {};
    const d = kind === 'easy' ? 1 : kind === 'hard' ? -1 : 0;
    p.shift = Math.max(-2, Math.min(2, (p.shift || 0) + d));
    this.set(p);
    if (topic && kind !== 'right') memories.add(`Found the explanation of "${topic.slice(0, 60)}" too ${kind === 'easy' ? 'easy' : 'hard'}.`, 'feedback');
    if (topic && kind === 'right') memories.add(`The level was just right for "${topic.slice(0, 60)}".`, 'feedback');
  },
};

export const memories = {
  list() {
    try { return JSON.parse(localStorage.getItem(MKEY) || '[]'); } catch { return []; }
  },
  save(list, { silent = false } = {}) { localStorage.setItem(MKEY, JSON.stringify(list.slice(-MAX_MEMORIES))); if (!silent) changed('memories'); },
  deleted() { try { return JSON.parse(localStorage.getItem(DKEY) || '[]'); } catch { return []; } },
  markDeleted(ids) { localStorage.setItem(DKEY, JSON.stringify([...new Set([...this.deleted(), ...ids])].slice(-400))); },
  // Replace many notes with a merged set (used when the AI tidies up its notes).
  replace(oldIds, notes, source = 'merged') {
    const drop = new Set(oldIds);
    this.markDeleted(oldIds);
    const keep = this.list().filter(m => !drop.has(m.id));
    this.save([...keep, ...notes.map(note => ({ id: uid(), note: String(note).slice(0, 200), source, at: Date.now() }))]);
  },
  add(note, source = 'ai') {
    note = String(note || '').trim().slice(0, 200);
    if (!note) return;
    const list = this.list();
    const norm = s => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (list.some(m => norm(m.note) === norm(note))) return;
    list.push({ id: uid(), note, source, at: Date.now() });
    this.save(list);
  },
  remove(id) { this.markDeleted([id]); this.save(this.list().filter(m => m.id !== id)); },
  clear() { this.markDeleted(this.list().map(m => m.id)); localStorage.removeItem(MKEY); changed('memories'); },
};

// The learner section appended to the system prompt.
export function learnerContext() {
  const p = profile.get();
  const lines = ['', 'ABOUT THE LEARNER (adapt every answer to this):'];
  if (p?.name) lines.push(`- Name: ${p.name}. You may address them by name now and then.`);
  if (p?.age) lines.push(`- Age: ${p.age}.`);
  lines.push('- ' + LEVEL_GUIDE[p?.level || 'basics']);
  if (p?.shift && SHIFT_GUIDE[p.shift]) lines.push('- ' + SHIFT_GUIDE[p.shift]);
  if (p?.interests) lines.push(`- Interests: ${p.interests}. Use them for examples when it fits.`);
  const styleText = { diagrams: 'include a diagram whenever possible', examples: 'always use a real-life example', steps: 'explain in numbered steps', short: 'keep answers short', questions: 'end with one short question to check understanding' };
  const st = (p?.styles || []).map(s => styleText[s]).filter(Boolean);
  if (st.length) lines.push(`- Preferred style: ${st.join('; ')}.`);
  const mem = memories.list().slice(-25);
  if (mem.length) {
    lines.push('- What you remember about this learner from earlier sessions (background only; never let it change the topic):');
    for (const m of mem) lines.push(`  * ${m.note}`);
  }
  if (record) lines.push('', record);
  const safe = p?.childSafe ?? true;
  if (safe || (p?.age && p.age < 13)) {
    lines.push('', 'SAFETY (child-safe mode): keep everything age-appropriate and kind. Never ask for or repeat personal details (full name, address, school, phone, photos). If the learner writes about something unsafe, upsetting or not suitable for children, respond gently, suggest talking to a parent or teacher, and steer back to learning. If they go off-topic, answer briefly and kindly, then bring them back to the lesson.');
  }
  lines.push('', 'MEMORY: if you notice something lasting and useful about the learner (an interest, something they find hard, a preferred way of learning, their level in a subject) that is not already listed above, add ONE final line {"type":"memory","note":"..."} (max 20 words). Do not add one otherwise.');
  return lines.join('\n');
}
