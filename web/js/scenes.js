// Textbook scenes: accurate diagrams the app draws itself, for the pictures school subjects use again and
// again (a volcano in cross-section, a circuit, a lab set-up, a cycle, layers, forces, light rays, a plant,
// a cell, the solar system, a food chain, the heart). Each scene knows exactly where every named part is,
// so labels always point at the right place and each part can glow as it is explained. The AI only picks
// the scene, which parts to label and (for some scenes) a few options; it never draws coordinates.
//
// A scene module exports: { name, title, match (RegExp for topics it fits), parts: [names], synonyms?,
//   options? (text for the AI), labels? (default labels), build(opts) -> { w, h, shapes, anchors:{part:[x,y]} } }
// Shapes use the "sketch" format of diagram.js (paths, polygons, circles, rects, kit parts).
import { labelScore } from './realdiagram.js';
import volcano from './scenes/volcano.js';
import circuit from './scenes/circuit.js';
import light from './scenes/light.js';
import lab from './scenes/lab.js';
import forces from './scenes/forces.js';
import plant from './scenes/plant.js';
import cell from './scenes/cell.js';
import heart from './scenes/heart.js';
import layers from './scenes/layers.js';
import waterCycle from './scenes/water_cycle.js';
import solarSystem from './scenes/solar_system.js';
import foodChain from './scenes/food_chain.js';

// Order matters when choosing by topic words: specific scenes first, the broadest (lab) last.
export const SCENES = Object.fromEntries([volcano, waterCycle, solarSystem, foodChain, heart, cell, plant, forces, light, circuit, layers, lab].map(s => [s.name, s]));

const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// The scene part a label refers to: its own name, a listed synonym, or a close textbook match.
// Strict: the part's own name or a listed alternative (ignoring case and a plural "s"), else a close
// match to a part's own name only. A label is never pinned to a part through a loosely related word
// (e.g. "Lungs" must not land on "Pulmonary artery" via "artery to the lungs").
const sing = t => norm(t).replace(/(?<=\w)(es|s)\b/g, '');
export function partFor(scene, label, anchors) {
  const want = sing(label);
  if (!want) return null;
  for (const name of Object.keys(anchors)) {
    if (sing(name) === want) return name;
    if ((scene.synonyms?.[name] || []).some(s => sing(s) === want)) return name;
  }
  let best = null, score = 0;
  for (const name of Object.keys(anchors)) { const sc = labelScore(label, name); if (sc > score) { best = name; score = sc; } }
  return score >= 6 ? best : null;
}

// Scenes drawn from a list the lesson must give (never their built-in example).
export const LIST_SCENES = { layers: 'layers', food_chain: 'organisms' };

// A scene part from the AI -> an ordinary labelled sketch. Labels the scene doesn't have are left out
// (never pointed at a guessed place); with no usable labels, the scene's own textbook labels are used.
export function sceneSketch(d) {
  const scene = SCENES[norm(d.scene || d.name || '').replace(/ /g, '_')];
  if (!scene) return null;
  const listKey = LIST_SCENES[scene.name];
  if (listKey && !(Array.isArray(d[listKey]) && d[listKey].length >= 2)) return null;   // no Earth layers for an atmosphere lesson
  let built;
  try { built = scene.build(d || {}); } catch (e) { console.warn('scene failed', scene.name, e); return null; }
  if (!built?.shapes?.length) return null;
  const asked = (Array.isArray(d.labels) ? d.labels : []).map(l => typeof l === 'string' ? l : l?.text).filter(Boolean);
  const used = new Set(), labels = [];
  for (const text of asked) {
    const part = partFor(scene, text, built.anchors);
    if (part && !used.has(part)) { used.add(part); labels.push({ text: String(text).slice(0, 40), x: built.anchors[part][0], y: built.anchors[part][1], aka: [part, ...(scene.synonyms?.[part] || [])] }); }
  }
  if (labels.length < 2 && asked.length < 2) for (const part of (built.labels || scene.labels || Object.keys(built.anchors)).slice(0, 8)) {
    if (!used.has(part) && built.anchors[part]) { used.add(part); labels.push({ text: part, x: built.anchors[part][0], y: built.anchors[part][1], aka: scene.synonyms?.[part] || [] }); }
  }
  return { type: 'diagram', kind: 'sketch', w: built.w, h: built.h, shapes: built.shapes, labels: labels.slice(0, 9), title: d.title || built.title || '', scene: scene.name };
}

// The scene that fits a topic, from its words (no AI needed): used when the AI gave no working picture.
// Only for a lesson's TOPIC (its title, the picture it asked for, the learner's question) - never for the
// words of the explanation, where "heart", "roots" or "forces" may mean something else entirely. Lessons
// in subjects with no textbook scenes (history, languages, maths, civics, arts...) never get one.
const SCENE_SUBJECTS = /scien|biolog|chemi|physic|geograph|earth|environment|evs|nature|astronom|ecolog|botan|zoolog|anatom|health|technolog|engineer|space|weather|climate|general/i;
export function sceneFor(text, { subject = '' } = {}) {
  if (subject && !SCENE_SUBJECTS.test(subject)) return null;
  const t = String(text || '');
  for (const s of Object.values(SCENES)) if (s.match?.test(t)) return s.name;
  return null;
}

// Whether a scene can show the parts the lesson asked for: most of them must be in it. (A "leaf cross
// section" with a palisade layer is not the whole-plant scene, even though both are about leaves.)
export function sceneFits(name, labels = [], opts = {}) {
  const scene = SCENES[name];
  if (!scene) return false;
  const want = (labels || []).map(l => typeof l === 'string' ? l : l?.text).filter(Boolean);
  if (want.length < 2) return true;
  let built; try { built = scene.build(opts); } catch { return false; }
  const hit = want.filter(l => partFor(scene, l, built.anchors)).length;
  return hit >= Math.ceil(want.length / 2);
}

// What the AI is told about scenes.
export const SCENE_PROMPT = Object.values(SCENES).map(s => `${s.name} (${s.title}; parts: ${s.parts.join(', ')}${s.options ? `; options: ${s.options}` : ''})`).join('\n');

// A ready scene diagram for a lesson section, labelling the parts its words mention (so each glows as it
// is explained), or the scene's usual textbook labels. `extra` passes options the AI gave (setup, layers…).
export function scenePart(name, text = '', extra = {}) {
  const scene = SCENES[name];
  if (!scene) return null;
  const low = ' ' + norm(text) + ' ';
  const said = scene.parts.filter(p => [p, ...(scene.synonyms?.[p] || [])].some(w => low.includes(' ' + norm(w) + ' ') || low.includes(' ' + norm(w) + 's ')));
  const labels = Array.isArray(extra.labels) && extra.labels.length >= 2 ? extra.labels : said.length >= 3 ? said : undefined;
  return { ...extra, type: 'diagram', kind: 'scene', scene: name, ...(labels ? { labels } : {}) };
}
