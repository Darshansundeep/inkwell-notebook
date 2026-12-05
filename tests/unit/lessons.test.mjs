// Lesson plumbing that runs without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findSubject, subjectFromSpec, SUBJECTS } from '../../web/js/drawlib.js';
import { KIT, expandKit } from '../../web/js/kit.js';

test('drawing subjects match whole words only', () => {
  assert.equal(findSubject('teach me to draw a cat')?.id, 'cat');
  assert.equal(findSubject('draw a carrot'), null);
  assert.equal(findSubject('my street'), null);
  assert.equal(findSubject('two owls')?.id, 'owl');
});

test('all 15 built-in drawings have 4-6 steps inside the box', () => {
  assert.equal(SUBJECTS.length, 15);
  for (const s of SUBJECTS) {
    assert.ok(s.steps.length >= 4 && s.steps.length <= 6, s.id);
    for (const st of s.steps) for (const pl of st.shape) for (const v of pl) assert.ok(v >= -2 && v <= 202, `${s.id} out of box`);
  }
});

test('AI-designed drawings are validated', () => {
  const good = [{ say: 'Body', shapes: [{ e: [100, 110, 40, 25] }] }, { say: 'Head', shapes: [{ c: [60, 70, 18] }] }, { say: 'Legs', shapes: [{ l: [80, 130, 80, 180] }, { l: [120, 130, 120, 180] }] }];
  assert.ok(subjectFromSpec('dog', good).subject);
  assert.match(subjectFromSpec('dog', good.slice(0, 2)).error, /3 to 8/);
  assert.match(subjectFromSpec('dog', [...good, { say: 'Tail', shapes: [{ l: [150, 100, 260, 90] }] }]).error, /outside/);
  assert.match(subjectFromSpec('dog', good.map(s => ({ ...s, shapes: [{ c: [100, 100, 3] }] }))).error, /too small/);
});

test('every kit part expands to drawable paths', () => {
  for (const name of Object.keys(KIT)) {
    const out = expandKit({ kit: name, x: 100, y: 100, s: 40, rot: 30 });
    assert.ok(out.length > 0 && out.every(o => /^M [-\d.]+ [-\d.]+( L [-\d.]+ [-\d.]+)+( Z)?$/.test(o.d)), name);
  }
  assert.equal(expandKit({ kit: 'no-such-part', x: 0, y: 0 }), null);
});

test('broken AI output lines are repaired or reduced to text, never written raw', async () => {
  const { PartParser } = await import('../../web/js/providers.js').catch(() => ({}));
  if (!PartParser) return; // providers.js needs browser globals in some setups
  const out = []; const p = new PartParser(x => out.push(x));
  p.push('{"type":"text","text":"Fine line."}\n{"type":"text","text":"Missing brace"\n{"type":"heading","text":"Trailing comma",}\n{"type":"diagram","kind":"flowchart",\nPlain prose line\n'); p.end();
  assert.deepEqual(out.map(o => o.type), ['text', 'text', 'heading', 'diagram', 'text']); // the cut-off diagram is repaired; an empty one is redrawn by the backup step
  assert.ok(!out.some(o => String(o.text).includes('{') || String(o.text).includes('"type"')));
});

test('lesson pages split at sections; lone titles join the next page', () => {
  const src = fs.readFileSync(new URL('../../web/js/ai.js', import.meta.url), 'utf8');
  const verdict = new Function(src.slice(src.indexOf('export function verdict'), src.indexOf('const snap')).replace('export ', '') + '; return verdict;')();
  const sections = new Function('verdict', src.slice(src.indexOf('function sections('), src.indexOf('export class MagicWriter')) + '; return sections;')(verdict);
  const H = t => ({ type: 'heading', text: t }), D = k => ({ type: 'diagram', kind: k }), T = t => ({ type: 'text', text: t }), S = t => ({ type: 'section', text: t });
  assert.equal(sections([H('A'), S('B'), D('x'), T('b'), S('C'), D('y'), T('c')]).length, 2);
  assert.equal(sections([H('Heart'), D('real'), T('a'), H('Remember'), T('b')]).length, 1);
  assert.equal(sections([{ type: 'feedback', result: 'wrong' }, T('x'.repeat(100))])[0].lesson, true);
  assert.equal(sections([{ type: 'feedback', result: 'correct' }, T('x'.repeat(100))])[0].lesson, false);
});

test('a part pretty-printed over several lines (or fenced) is read, and a broken line does not swallow the lesson', async () => {
  const { PartParser } = await import('../../web/js/providers.js');
  const d = { type: 'diagram', kind: 'sketch', w: 200, h: 200, shapes: [{ shape: 'circle', x: 100, y: 100, r: 90 }], labels: [{ text: 'Crust', x: 100, y: 12 }] };
  for (const text of [JSON.stringify(d, null, 2), '```json\n' + JSON.stringify(d, null, 2) + '\n```']) {
    const out = []; const p = new PartParser(x => out.push(x)); p.push(text); p.end();
    assert.equal(out.length, 1); assert.equal(out[0].shapes.length, 1);
  }
  const out = []; const p = new PartParser(x => out.push(x));
  p.push('{"type":"diagram","kind":"flowchart",\nPlain prose line\n{"type":"text","text":"After."}\n'); p.end();
  assert.deepEqual(out.map(o => o.text || o.type), ['diagram', 'Plain prose line', 'After.']);
});

test('when no picture can be found or drawn, one is built from the lesson itself', async () => {
  const { localVisual } = await import('../../web/js/ai.js');
  const B = t => ({ type: 'bullet', text: t });
  const layers = localVisual({ title: 'Layers of the Earth', parts: [{ type: 'text', text: 'Our planet has 4 layers.' }, B('1. Crust - thin rocky skin.'), B('2. Mantle - hot rock.'), B('3. Outer core - liquid iron.'), B('4. Inner core - solid iron.')] });
  assert.equal(layers.kind, 'sketch'); assert.deepEqual(layers.labels.map(l => l.text), ['Crust', 'Mantle', 'Outer core', 'Inner core']);
  const steps = localVisual({ title: 'Making tea', parts: [{ type: 'text', text: 'First boil water, then:' }, B('Boil: heat the water.'), B('Steep: add the leaves.'), B('Pour: into a cup.')] });
  assert.equal(steps.kind, 'flowchart'); assert.equal(steps.nodes.length, 3);
  const ideas = localVisual({ title: 'Friction', parts: [{ type: 'text', text: 'Friction slows moving things down. Rough surfaces make more friction. Oil makes less friction.' }] });
  assert.equal(ideas.kind, 'mindmap');
});

test('flat layers (skin, soil) are stacked bands, round ones (Earth, atom) are rings', async () => {
  const { localVisual } = await import('../../web/js/ai.js');
  const B = t => ({ type: 'bullet', text: t });
  const skin = localVisual({ title: 'Layers of the skin', parts: [{ type: 'text', text: 'Skin has 3 layers.' }, B('Epidermis - the outer layer.'), B('Dermis - the middle layer.'), B('Hypodermis - the fat layer.')] });
  assert.ok(skin.shapes.every(s => s.shape === 'rect')); assert.deepEqual(skin.labels.map(l => l.text), ['Epidermis', 'Dermis', 'Hypodermis']);
  assert.ok(skin.labels[0].y < skin.labels[2].y, 'top layer first');
  const soil = localVisual({ title: 'Soil layers', parts: [{ type: 'text', text: 'Soil forms in layers called horizons.' }, B('Topsoil: dark and rich.'), B('Subsoil: clay and minerals.'), B('Bedrock: solid rock.')] });
  assert.equal(soil.shapes[0].shape, 'rect');
  const atom = localVisual({ title: 'Inside an atom', parts: [{ type: 'text', text: 'An atom has a nucleus and electron shells.' }, B('Nucleus: protons and neutrons.'), B('Inner shell: up to 2 electrons.'), B('Outer shell: up to 8 electrons.')] });
  assert.equal(atom.shapes[0].shape, 'circle'); assert.equal(atom.labels.at(-1).text, 'Nucleus', 'the nucleus is the centre ring');
});

test('every common reply shape is read into parts, never written as raw code', async () => {
  const { PartParser } = await import('../../web/js/providers.js');
  const A = { type: 'heading', text: 'Volcanoes' }, B = { type: 'text', text: 'Magma {rises}.' };
  for (const t of [JSON.stringify([A, B]), JSON.stringify([A, B], null, 2), JSON.stringify({ parts: [A, B] }), JSON.stringify({ parts: [A, B] }, null, 2),
    JSON.stringify(A) + ' ' + JSON.stringify(B), '<think>\nplan {x}\n</think>\n' + JSON.stringify(A) + '\n' + JSON.stringify(B)]) {
    const out = []; const p = new PartParser(x => out.push(x)); p.push(t); p.end();
    assert.deepEqual(out.map(o => o.type), ['heading', 'text'], t.slice(0, 40));
    assert.ok(!out.some(o => /^\[|"type"/.test(String(o.text))));
  }
});
