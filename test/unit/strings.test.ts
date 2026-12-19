import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SYSTEMS } from '../../src/systems/registry';
import {
  attachOptions,
  CONNECTOR_LINE,
  failureLine,
  HOW_STEPS,
  layoutsLine,
  STEP_INSTRUCTION,
  tryLine,
  WARNING_TEXT,
  approx,
  backLine,
  contactLine,
  count,
  FIT_TEXT,
  FORMAT_LABEL,
  MESH_LABEL,
  meshState,
  modelSize,
  notSolidMessage,
  PROXY_ACTION,
  proxyMessage,
  STAGE_LABEL,
  statusError,
  statusWorking,
  triangleCount,
  UNIT_CHOICES,
  UNIT_LABEL,
  unitChoices,
  unitQuestion,
  unitSource,
  useUnit,
  sideName,
  upLine,
  viewerLabel,
} from '../../src/app/strings';
import type { Body, ModelData, RepairReport, Unit, UnitSuggestion } from '../../src/geom/types';
import { loadModel } from '../../src/io/load';
import { binaryStl, slab } from '../fixtures/gen';

describe('app/strings', () => {
  it('writes a model size as its three extents in mm', () => {
    expect(modelSize({ min: [-50, -10, -30], max: [50, 10, 30] })).toBe('100 × 20 × 60 mm');
    expect(modelSize({ min: [0, 0, 0], max: [8.25, 0.04, 1234.56] })).toBe('8.3 × 0 × 1234.6 mm');
  });

  it('counts triangles', () => {
    expect(triangleCount(1)).toBe('1 triangle');
    expect(triangleCount(12)).toBe('12 triangles');
    expect(triangleCount(1234567)).toBe('1,234,567 triangles');
    expect(count(1234567)).toBe('1,234,567');
  });

  it('names formats and stages', () => {
    expect(FORMAT_LABEL['3mf']).toBe('3MF');
    const labels = Object.values(STAGE_LABEL);
    expect(labels).toHaveLength(19);
    expect(new Set(labels).size).toBe(19);
    expect(STAGE_LABEL.proxy).toBe('simplifying the view');
    expect(STAGE_LABEL.update).toBe('updating the model');
    expect(labels.filter((label) => label === '')).toEqual([]);
  });

  it('writes the proxy banner with both counts as the Triangles row writes them', () => {
    expect(proxyMessage(591_780, 2_000_002)).toBe(
      'Large model: the view shows a simplified copy of 591,780 triangles; the model has 2,000,002.',
    );
    expect(proxyMessage(638_184, 5_000_000)).toBe(
      'Large model: the view shows a simplified copy of 638,184 triangles; the model has 5,000,000.',
    );
    expect(PROXY_ACTION).toBe('Measurements and connectors use every triangle.');
  });

  it('writes the status strip', () => {
    expect(statusWorking('read')).toBe('WORKING: reading the file');
    expect(statusError('x')).toBe('ERROR: x');
  });

  it.each([
    [[true, true], 0, 1, 'Watertight ✓'], // two cubes sharing an edge: solid, one non-manifold edge
    [[true, false], 1234, 2, 'Open edges: 1,234'],
    [[false], 0, 1, 'Non-manifold edges: 1'],
    [[false], 0, 0, 'Not a closed solid'],
  ])('writes the Mesh row from the solid flags first: %j, open %i, non-manifold %i', (solid, openEdges, nonManifoldEdges, text) => {
    const bodies = solid.map((s): Body => ({ name: 'B', triStart: 0, triCount: 1, solid: s, included: true }));
    const report: RepairReport = { welded: 0, degenerate: 0, duplicate: 0, flipped: 0, openEdges, nonManifoldEdges, holesFilled: 0, nanDropped: 0 };
    expect(MESH_LABEL).toBe('Mesh');
    expect(meshState({ bodies, report })).toBe(text);
  });

  it.each([
    [3.937007904, '3.94'],
    [208.28, '208'],
    [8.2, '8.2'],
    [0.12, '0.12'],
    [1234.5, '1,230'],
    [99.95, '100'],
    [999.6, '1,000'],
    // toPrecision(3), then toLocaleString('en'), gives "0.039" and "0": it keeps three fraction digits.
    [0.0394, '0.0394'],
    [0.0004, '0.0004'],
  ])('approx(%f) is %s: at most three significant digits, grouped', (x, text) => {
    expect(approx(x)).toBe(text);
  });

  it.each([
    ['inch', 3.937007904, 25.4, 'Only 3.94 mm across. Is this in inches?', 'Use inches → 100 mm'],
    ['m', 0.12, 1000, 'Only 0.12 mm across. Is this in metres?', 'Use metres → 120 mm'],
    ['m', 0.0394, 1000, 'Only 0.0394 mm across. Is this in metres?', 'Use metres → 39.4 mm'],
    ['micron', 4000, 0.001, '4,000 mm across. Is this in microns?', 'Use microns → 4 mm'],
  ] as const)('asks about %s at L %f', (unit, L, scaleToMm, question, use) => {
    const s: UnitSuggestion = { unit, scaleToMm, resultingMaxExtent: L * scaleToMm, alternatives: [] };
    expect(unitQuestion(s, L)).toBe(question);
    expect(useUnit(s)).toBe(use);
  });

  it.each([
    [null, 'mm', 'Assumed: the file does not say'],
    [null, 'inch', 'Set here: the file does not say'],
    ['mm', 'mm', 'Declared in the file'],
    ['mm', 'inch', 'Set here: the file declares mm'],
    ['micron', 'mm', 'Set here: the file declares \u00b5m'],
  ] as const)('names where the unit comes from: declared %s, applied %s', (declared, applied, text) => {
    const unit: ModelData['unit'] = { declared, applied, scaleToMm: 1, suggestion: null };
    expect(unitSource(unit)).toBe(text);
  });

  it('offers mm, cm, m and inch, and labels all six units', () => {
    expect(UNIT_CHOICES).toEqual(['mm', 'cm', 'm', 'inch']);
    expect(Object.entries(UNIT_LABEL)).toEqual(
      Object.entries({ mm: 'mm', cm: 'cm', m: 'm', inch: 'inch', micron: '\u00b5m', foot: 'ft' } satisfies Record<Unit, string>),
    );
  });

  // Adding only the applied unit would lose the micron suggestion and the declared foot once mm is applied.
  it.each([
    [null, 'mm', 'inch', ['mm', 'cm', 'm', 'inch']],
    [null, 'mm', 'micron', ['mm', 'cm', 'm', 'inch', 'micron']],
    [null, 'micron', 'micron', ['mm', 'cm', 'm', 'inch', 'micron']],
    ['foot', 'mm', null, ['mm', 'cm', 'm', 'inch', 'foot']],
    ['micron', 'foot', null, ['mm', 'cm', 'm', 'inch', 'foot', 'micron']],
  ] as const)('keeps every unit the model can come back to: declared %s, applied %s, suggested %s', (declared, applied, suggested, choices) => {
    const suggestion: UnitSuggestion | null = suggested && { unit: suggested, scaleToMm: 1, resultingMaxExtent: 1, alternatives: [] };
    expect(unitChoices({ declared, applied, scaleToMm: 1, suggestion })).toEqual(choices);
  });

  // [solid, included] per body.
  it.each([
    [[[false, true]], 'This model is not a closed solid.'],
    [[[false, true], [true, true]], '1 of 2 bodies is not a closed solid.'],
    [[[false, true], [false, true], [true, true]], '2 of 3 bodies are not closed solids.'],
    [[[false, true], [false, false]], 'This model is not a closed solid.'],
  ] as const)('counts the included bodies that are not solid: %j', (flags, text) => {
    const bodies = flags.map(([solid, included]): Body => ({ name: 'B', triStart: 0, triCount: 1, solid, included }));
    expect(notSolidMessage(bodies)).toBe(text);
  });

  it('labels the 3D view with the file, its size and its triangle count', async () => {
    const model = await loadModel(binaryStl(await slab()), 'slab.stl', async () => {});
    expect(viewerLabel('slab.stl', model)).toBe('3D view of slab.stl: 100 × 20 × 60 mm, 12 triangles');
  });

  it('names the side a back faces: within 10° of an axis by its side, else slanted near the nearest', () => {
    expect(backLine([0, -1, 0])).toBe('Back: the −Y side');
    expect(upLine([0, 0, 1])).toBe('Up: the top (+Z)');
    expect([[0, 1, 0], [-1, 0, 0], [1, 0, 0], [0, 0, -1], [0, 0, 1]].map((n) => sideName(n as [number, number, number]))).toEqual([
      'the +Y side',
      'the −X side',
      'the +X side',
      'the bottom (−Z)',
      'the top (+Z)',
    ]);
    expect(sideName([-0.0654, -0.9979, 0])).toBe('the −Y side'); // 3.75°
    const at = (deg: number): [number, number, number] => [Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180), 0];
    expect(sideName(at(9.9))).toBe('the −Y side');
    expect(sideName(at(10.1))).toBe('a slanted face near the −Y side');
    expect(sideName([Math.SQRT1_2, -Math.SQRT1_2, 0])).toBe('a slanted face near the −Y side'); // a tie: the first in order
    expect(sideName([0.3, 0, -0.954])).toBe('a slanted face near the bottom (−Z)');
  });

  it('writes the contact area to three significant digits and the fit as what it has room for', () => {
    expect([6000, 14400, 266.12, 9.300006].map(contactLine)).toEqual(['Contact 6,000 mm²', 'Contact 14,400 mm²', 'Contact 266 mm²', 'Contact 9.3 mm²']);
    expect(FIT_TEXT).toEqual([
      'No room for one support on this side',
      'Room for one support',
      'Room for two supports side by side',
      'Room for two supports and a stabiliser row',
    ]);
  });
});

describe('app/strings: steps, onboarding and placement (L4b-lite)', () => {
  it('How it works has the five steps in order; every active step has an instruction line', () => {
    expect(HOW_STEPS).toEqual([
      'Choose your wall system',
      'Drop your model',
      'Click the side that goes against the board',
      'Pick a layout',
      'Download and print',
    ]);
    for (const k of [1, 2, 3, 4, 5] as const) expect(STEP_INSTRUCTION[k].length).toBeGreaterThan(0);
  });

  it('counts layouts', () => {
    expect(layoutsLine(1)).toBe('1 layout fits');
    expect(layoutsLine(5)).toBe('5 layouts fit');
  });

  it("says why no layout fits, with §6.8's numbers, and what to try", () => {
    const tooSmall = { reason: 'too-small' as const, detail: { contactW: 6, contactH: 30, needW: 8.6, needH: 10.5 }, try: null };
    expect(failureLine(tooSmall, 'Skadis hook')).toBe('The flat side is 6 × 30 mm; a Skadis hook needs 8.6 × 10.5 mm.');
    expect(failureLine({ reason: 'no-contact', detail: {}, try: null }, 'Skadis hook')).toBe('Nothing on this side sits flat against the board.');
    expect(failureLine({ reason: 'too-low', detail: {}, try: null }, 'Skadis hook')).toBe(
      'The part is too low here for a Skadis hook above the print bed: as the file prints, it would reach below the bottom of the part.',
    );
    expect(tryLine(tooSmall, (id) => id)).toBe('Try another side: press Change in step 3 and click a larger flat side of the part.');
    expect(tryLine({ ...tooSmall, try: { attach: 'fused' } }, (id) => id)).toBe('Try printed on the part, in step 1.');
    expect(tryLine({ ...tooSmall, try: { connectorId: 'skadis.hook' } }, () => 'Skadis hook')).toBe('Try the Skadis hook, in step 1.');
  });

  it('every warning code the search gives and every connector offered has text', () => {
    for (const code of ['single-pivot', 'lever-high', 'com-above-hooks', 'rear-space', 'wider-than-board', 'needs-side-print']) expect(WARNING_TEXT[code]).toBeTruthy();
    for (const system of SYSTEMS) for (const c of system.connectors.filter((d) => d.status !== 'planned')) expect(CONNECTOR_LINE[c.id]).toBeTruthy();
    const search = readFileSync(new URL('../../src/placement/search.ts', import.meta.url), 'utf8');
    for (const [, code] of search.matchAll(/code: '([a-z-]+)'/g)) expect(WARNING_TEXT[code ?? ''], code).toBeTruthy();
  });

  it('the attach line: a sentence for one mode, Auto and each mode for more', () => {
    expect(attachOptions({ attach: ['fused'] }, null)).toEqual({ only: 'Attached: Printed on the part' });
    expect(attachOptions({ attach: ['fused', 'insert'] }, 'insert')).toEqual({
      options: [
        { value: 'auto', label: 'Auto (Printed separately, glued in)' },
        { value: 'fused', label: 'Printed on the part' },
        { value: 'insert', label: 'Printed separately, glued in' },
      ],
    });
    const auto = attachOptions({ attach: ['fused', 'insert'] }, null);
    expect('options' in auto && auto.options[0]).toEqual({ value: 'auto', label: 'Auto (Printed on the part)' });
  });
});
