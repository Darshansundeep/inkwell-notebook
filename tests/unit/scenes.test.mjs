// Every textbook scene: builds, stays inside its box, names map to their own parts, and the right scene
// is chosen for a topic (and none for topics it doesn't fit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCENES, sceneSketch, sceneFor, scenePart, sceneFits, partFor } from '../../web/js/scenes.js';

// List scenes are only drawn with the lesson's own list.
const base = s => s.name === 'layers' ? { layers: ['Crust', 'Mantle', 'Outer core', 'Inner core'] } : s.name === 'food_chain' ? { organisms: ['Grass', 'Grasshopper', 'Frog', 'Snake'] } : {};

test('every scene builds, with every labelled point inside the drawing', () => {
  assert.ok(Object.keys(SCENES).length >= 1);
  for (const s of Object.values(SCENES)) {
    const b = s.build(base(s));
    assert.ok(b.w > 50 && b.h > 50 && b.shapes.length > 3, s.name);
    for (const [part, [x, y]] of Object.entries(b.anchors)) assert.ok(x >= 0 && x <= b.w && y >= 0 && y <= b.h, `${s.name}: ${part} at ${x},${y} is outside ${b.w}x${b.h}`);
    const sk = sceneSketch({ scene: s.name, ...base(s) });
    assert.ok(sk && sk.labels.length >= 2, `${s.name} default labels`);
  }
});

test('each part name (and each synonym) labels its own part', () => {
  for (const s of Object.values(SCENES)) {
    const b = s.build(base(s));
    for (const part of Object.keys(b.anchors)) {
      const sk = sceneSketch({ scene: s.name, ...base(s), labels: [part, Object.keys(b.anchors).find(p => p !== part)] });
      const l = sk.labels.find(x => x.text === part);
      assert.ok(l && l.x === b.anchors[part][0] && l.y === b.anchors[part][1], `${s.name}: "${part}" should point at its own spot`);
      for (const syn of s.synonyms?.[part] || []) {
        const sk2 = sceneSketch({ scene: s.name, ...base(s), labels: [syn, Object.keys(b.anchors).find(p => p !== part)] });
        const l2 = sk2.labels.find(x => x.text === syn);
        assert.ok(!l2 || (l2.x === b.anchors[part][0] && l2.y === b.anchors[part][1]), `${s.name}: synonym "${syn}" should point at ${part}`);
      }
    }
  }
});

test('labels a scene does not have are left out, never pointed at a guessed place', () => {
  for (const s of Object.values(SCENES)) {
    const sk = sceneSketch({ scene: s.name, ...base(s), labels: ['Quantum flux capacitor', 'Banana'] });
    assert.ok(!sk || !sk.labels.some(l => /flux|banana/i.test(l.text)), s.name);
  }
});

test('topics pick the right scene, and unrelated topics pick none', () => {
  const want = { volcano: ['How does a volcano erupt?', 'What is lava made of?'] };
  for (const [name, qs] of Object.entries(want)) if (SCENES[name]) for (const q of qs) assert.equal(sceneFor(q), name, q);
  for (const q of ['What is 7 times 8?', 'Who was Akbar?', 'Explain the past tense', 'Write a poem about rain', 'How do I charge my phone?', 'What is a prime number?'])
    assert.equal(sceneFor(q), null, q);
});

test('a scene for a lesson section labels the parts the lesson talks about', () => {
  if (!SCENES.volcano) return;
  const p = scenePart('volcano', 'Molten rock collects in the magma chamber, rises up the main vent and bursts out of the crater.');
  assert.deepEqual(p.labels, ['Crater', 'Main vent', 'Magma chamber']);
});

test('question bank: every question gets its scene, and no question gets a wrong one', async () => {
  const { QUESTIONS } = await import('../coverage/questions.mjs');
  const wrong = [];
  for (const [q, want] of QUESTIONS) {
    const got = sceneFor(q);
    if (want && SCENES[want] && got !== want) wrong.push(`"${q}": expected ${want}, got ${got}`);
    if (!want && got) wrong.push(`"${q}": expected no scene, got ${got}`);
    if (want && !SCENES[want] && got) wrong.push(`"${q}": expected ${want} (not built yet), got ${got}`);
  }
  assert.deepEqual(wrong, []);
});

// From the QA pass: a wrong scene must never be chosen or labelled.
test('scenes are chosen from the topic, and never for subjects without textbook scenes', () => {
  assert.equal(sceneFor('The heart of democracy', { subject: 'Civics' }), null);
  assert.equal(sceneFor('Metaphors: her heart is a lion', { subject: 'English' }), null);
  assert.equal(sceneFor('Causes of World War 1: armed forces', { subject: 'History' }), null);
  assert.equal(sceneFor('Square roots', { subject: 'Maths' }), null);
  assert.equal(sceneFor('How does a cell phone work?'), null);
  assert.equal(sceneFor('How the heart pumps blood', { subject: 'Biology' }), 'heart');
});

test('a scene is not used when it lacks the parts the lesson asked for', () => {
  assert.equal(sceneFits('plant', ['Palisade layer', 'Stomata', 'Guard cell', 'Spongy layer']), false);
  assert.equal(sceneFits('heart', ['Aorta', 'Left ventricle', 'Right atrium']), true);
});

test('labels are never pinned to a part through a loosely related word', () => {
  const heart = SCENES.heart, b = heart.build({});
  assert.equal(partFor(heart, 'Lungs', b.anchors), null);
  assert.equal(partFor(heart, 'Mitral valve', b.anchors), 'Bicuspid valve');
  assert.equal(partFor(heart, 'aortas', b.anchors), 'Aorta');
});

test('list scenes are never drawn with their built-in example', () => {
  assert.equal(sceneSketch({ scene: 'layers', labels: ['Troposphere', 'Stratosphere'] }), null);
  assert.equal(sceneSketch({ scene: 'food_chain' }), null);
  const air = sceneSketch({ scene: 'layers', layers: ['Exosphere', 'Thermosphere', 'Mesosphere', 'Stratosphere', 'Troposphere'], labels: ['Troposphere', 'Stratosphere'] });
  assert.ok(air && !air.labels.some(l => /crust|mantle|core/i.test(l.text)));
});
