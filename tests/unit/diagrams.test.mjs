// Label matching, search and the diagram converter, against saved real diagrams.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { labelScore, bestPart, relaxQuery, convertSvg, diagramFit, goodEnough } from '../../web/js/realdiagram.js';

const fixture = n => fs.readFileSync(new URL(`../fixtures/diagrams/${n}.svg`, import.meta.url), 'utf8');

test('names that only share a direction or size word never match', () => {
  for (const [a, b] of [['Right atrium', 'Right lung'], ['Large intestine', 'Small intestine'], ['Upper mantle', 'Lower mantle'], ['Optic nerve', 'Cochlear nerve'],
    ['Pulmonary artery', 'Pulmonary valve'], ['Cell membrane', 'Nuclear membrane'], ['Ear canal', 'Semicircular canals'], ['Intake valve', 'Exhaust valve']])
    assert.equal(labelScore(a, b), 0, `${a} must not match ${b}`);
});

test('plurals, spacing and textbook synonyms match', () => {
  for (const [a, b] of [['Ribosome', 'Ribosomes'], ['Brain stem', 'Brainstem'], ['Oesophagus', 'Esophagus'], ['Eardrum', 'Tympanic membrane'], ['Hammer', 'Malleus'],
    ['Cell membrane', 'Plasma membrane'], ['Left ventricle', 'Left Ventricle'], ['Vena cava', 'Superior vena cava']])
    assert.ok(labelScore(a, b) >= 6, `${a} should match ${b}`);
});

test('over-specific searches are simplified', () => {
  assert.equal(relaxQuery("earth's layers"), 'earth structure');
  assert.equal(relaxQuery('leaf cross section'), 'leaf');
  assert.equal(relaxQuery('insect body parts'), 'insect');
});

test('the heart converts with its textbook labels and the lesson parts are found', () => {
  const d = convertSvg(fixture('heart'));
  const want = ['Aorta', 'Right atrium', 'Left atrium', 'Right ventricle', 'Left ventricle', 'Superior vena cava'];
  for (const w of want) assert.ok(bestPart(w, d.parts), `heart should label ${w}`);
  assert.ok(goodEnough(diagramFit(d, want), want));
});

test('label points are on the drawing, not on blank paper or the page frame (eye)', () => {
  const d = convertSvg(fixture('eye'));
  assert.ok(!d.parts.some(p => /^retina$/i.test(p.name) && p.direct), 'the unpointed Retina label must not be kept in blank space');
  assert.ok(d.parts.length >= 8);
});

test('ear: synonyms reach the textbook names', () => {
  const d = convertSvg(fixture('ear'));
  for (const w of ['Eardrum', 'Hammer', 'Anvil', 'Cochlea']) assert.ok(bestPart(w, d.parts), `ear should label ${w}`);
  assert.ok(!bestPart('Ear canal', d.parts) || !/semicircular/i.test(bestPart('Ear canal', d.parts).name));
});

test('stacked labels stay separate, two-line labels join', () => {
  const d = convertSvg(fixture('digestive'));
  const names = d.parts.map(p => p.name);
  for (const n of ['Palate', 'Uvula', 'Tongue', 'Teeth']) assert.ok(names.includes(n), `${n} should be its own label`);
  assert.ok(!names.some(n => /Palate Uvula|Tongue Teeth/.test(n)));
});

test('a cell with many tiny dots is not mistaken for drawn lettering; drawn-lettering files are rejected', () => {
  assert.equal(convertSvg(fixture('animal-cell')).stats.letterShapes, false);
  const pc = convertSvg(fixture('plant-cell'));
  assert.ok(pc.stats.letterShapes || !goodEnough(diagramFit(pc, ['Cell wall', 'Nucleus', 'Chloroplast', 'Vacuole']), ['Cell wall', 'Nucleus', 'Chloroplast', 'Vacuole']));
});
