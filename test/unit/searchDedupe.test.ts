// GF14's dedupe (owner decision 63): a card whose pieces sit in the same places as an earlier card's is not offered, on a
// styled board and an unstyled one. No real style or pattern copies another (skadis.test.ts pins the styles' shapes as
// disjoint), so the registry is given a copy here: Skadis a fifth style `twin` whose patterns are Balanced's under ids
// `twin-*`, Multiboard a pattern `two_again` that is `two` under its own label. Switched off, the registry is as shipped.
import { describe, expect, it, vi } from 'vitest';
import { mountContext } from '../../src/analysis/mountFrame';
import { bodyProps } from '../../src/geom/massprops';
import { NO_PACE } from '../../src/geom/pace';
import { distanceToEdge, summedArea } from '../../src/geom/raster';
import type { Plane, TriMesh } from '../../src/geom/types';
import { alike, sitesKey, suggest, type SearchInput } from '../../src/placement/search';
import type { Points } from '../../src/systems/lattice';
import { systemOf } from '../../src/systems/registry';
import type { ConnectorDef, PatternDef, PlaceRequest, StyleDef, Suggestion } from '../../src/systems/types';
import { binOnPlate } from '../fixtures/gen';

const copies = vi.hoisted(() => ({ on: false }));

/** `def` with `styles` and `patterns` that gain `more` while `copies.on`. */
function withCopies(def: ConnectorDef, more: { styles?: StyleDef[]; patterns: PatternDef[] }): ConnectorDef {
  const styles = def.styles && [...def.styles, ...(more.styles ?? [])];
  const patterns = [...def.patterns, ...more.patterns];
  return Object.defineProperties(
    { ...def },
    {
      styles: { get: () => (copies.on ? styles : def.styles), enumerable: true },
      patterns: { get: () => (copies.on ? patterns : def.patterns), enumerable: true },
    },
  );
}

vi.mock('../../src/systems/skadis', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/systems/skadis')>();
  const twins = real.HOOK.patterns.filter((p) => p.style === 'balanced').map((p) => ({ ...p, id: `twin-${p.id}`, label: `Twin: ${p.label}`, style: 'twin' }));
  const HOOK = withCopies(real.HOOK, { styles: [{ id: 'twin', label: 'Twin', line: 'Balanced’s hooks under another name.' }], patterns: twins });
  return { ...real, HOOK, SKADIS: { ...real.SKADIS, connectors: [HOOK] } };
});

vi.mock('../../src/systems/multiconnect', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/systems/multiconnect')>();
  const two = real.MULTIBOARD_SLOT.patterns.find((p) => p.id === 'two') as PatternDef;
  const MULTIBOARD_SLOT = withCopies(real.MULTIBOARD_SLOT, { patterns: [{ ...two, id: 'two_again', label: 'Two slots again' }] });
  return { ...real, MULTIBOARD_SLOT, MULTIBOARD: { ...real.MULTIBOARD, connectors: [MULTIBOARD_SLOT] } };
});

async function inputOf(mesh: TriMesh, plane: Plane): Promise<SearchInput> {
  const tris = Uint32Array.from({ length: mesh.indices.length / 3 }, (_, i) => i);
  const props = await bodyProps(mesh, { name: 'b', triStart: 0, triCount: tris.length, solid: true, included: true }, NO_PACE);
  const mount = await mountContext(mesh, tris, plane, [0, 0, 1], props.com ?? [0, 0, 0], props.volume, NO_PACE);
  return { mount, sat: await summedArea(mount.contact, NO_PACE), dt: await distanceToEdge(mount.contact, NO_PACE) };
}

/** The cards for `req` on `input`, with the copies in the registry (`on`) or without. */
async function cardsWith(on: boolean, req: PlaceRequest, input: SearchInput): Promise<Suggestion[]> {
  copies.on = on;
  try {
    return (await suggest(req, input, NO_PACE)).suggestions;
  } finally {
    copies.on = false;
  }
}

/** A card's pattern and its pieces in W. */
const sitesOf = (systemId: string, s: Suggestion) => [s.patternId, sitesKey(systemOf(systemId)?.lattice as Points, s)];

const noTwoAlike = (systemId: string, cards: readonly Suggestion[]): void => {
  const L = systemOf(systemId)?.lattice as Points;
  for (const [a, sa] of cards.entries()) for (const sb of cards.slice(a + 1)) expect(alike(sitesKey(L, sa), sitesKey(L, sb)), `${sa.label} and ${sb.label}`).toBe(false);
};

describe('placement/search: no two cards alike (GF14, owner decision 63)', () => {
  it('a card alike an earlier one is not offered, on styled and unstyled boards', async () => {
    const input = await inputOf(await binOnPlate(), { n: [0, -1, 0], d: 4 });
    const hook = systemOf('skadis')?.connectors[0] as ConnectorDef;
    copies.on = true;
    expect(hook.styles?.map((s) => s.id)).toContain('twin');
    copies.on = false;
    expect(hook.styles?.map((s) => s.id)).not.toContain('twin');

    // Skadis (styles): the twin's best layout is Balanced's own, which comes earlier; the table's four, none twin.
    const skadis: PlaceRequest = { systemId: 'skadis', connectorId: 'skadis.hook', attach: 'fused', params: {} };
    const styled = await cardsWith(true, skadis, input);
    expect(styled.map((s) => s.style)).toEqual(['balanced', 'hook-tab', 'all-rows', 'top']);
    expect(styled.map((s) => sitesOf('skadis', s))).toEqual((await cardsWith(false, skadis, input)).map((s) => sitesOf('skadis', s)));
    noTwoAlike('skadis', styled);

    // Multiboard (no styles): `two_again` fills wherever `two` does and ranks after it; each copy is skipped before
    // the cap counts it, so the cards are the shipped ones, pattern ids and sites.
    const multiboard: PlaceRequest = { systemId: 'multiboard', connectorId: 'multiboard.slot', attach: 'auto', params: {} };
    const unstyled = await cardsWith(true, multiboard, input);
    const shipped = await cardsWith(false, multiboard, input);
    expect(shipped.length).toBeGreaterThan(1);
    expect(unstyled.map((s) => s.patternId)).not.toContain('two_again');
    expect(unstyled.map((s) => sitesOf('multiboard', s))).toEqual(shipped.map((s) => sitesOf('multiboard', s)));
    noTwoAlike('multiboard', unstyled);
  }, 60_000);
});
