// GF14 (owner decisions 57 and 63): the 25 parts of the orientation zoo and the hold-out set, in their natural pose,
// through a session as the app runs it, on every board. The cards are pinned as measured when the Lock-plug ready card
// went (PLAN GF14's "Measurements"): a dedupe that dropped a real card, or a style that came back, breaks the table. No
// two cards of a result hold the same pieces in the same places; the Skadis cards whose top hooks leave room for a lock
// plug say so, and the card 'often' picks has room on every part.
import { describe, expect, it } from 'vitest';
import { autoLayout } from '../../src/app/guided';
import { NO_PACE } from '../../src/geom/pace';
import { summedArea } from '../../src/geom/raster';
import type { Vec3 } from '../../src/geom/types';
import { alike, sitesKey, topLockFree } from '../../src/placement/search';
import type { OpContext } from '../../src/rpc/server';
import type { Points } from '../../src/systems/lattice';
import { connectorOf, effectiveParams, systemOf } from '../../src/systems/registry';
import type { SuggestResult } from '../../src/systems/types';
import { createSession } from '../../src/workers/session';
import { binaryStl } from '../fixtures/gen';
import { holdOutParts, POSES, posed, zooParts } from '../fixtures/zoo';

const ctx = (): OpContext => ({ progress: () => {}, yield: async () => {}, check: () => {} });

/** Per part: its Skadis cards' styles in card order, the card 'often' picks, and the Multiboard and openGrid counts. */
const TABLE: Record<string, { skadis: string[]; often: string; multiboard: number; opengrid: number }> = {
  tray200x150x30: { skadis: ['hook-tab', 'top'], often: 'hook-tab', multiboard: 4, opengrid: 4 },
  tray300x200x20: { skadis: ['top'], often: 'top', multiboard: 0, opengrid: 0 },
  tray100x100x15: { skadis: ['top'], often: 'top', multiboard: 0, opengrid: 0 },
  tray120x40x25: { skadis: ['top'], often: 'top', multiboard: 5, opengrid: 5 },
  deepBin60x60x80: { skadis: ['balanced', 'hook-tab', 'top'], often: 'balanced', multiboard: 2, opengrid: 2 },
  sampleBin: { skadis: ['balanced', 'hook-tab', 'all-rows', 'top'], often: 'balanced', multiboard: 5, opengrid: 4 },
  binOnPlate: { skadis: ['balanced', 'hook-tab', 'all-rows', 'top'], often: 'balanced', multiboard: 5, opengrid: 5 },
  cupR35h90: { skadis: ['balanced', 'hook-tab', 'top'], often: 'balanced', multiboard: 0, opengrid: 0 },
  cubbyOpenFront: { skadis: ['balanced', 'hook-tab', 'all-rows', 'top'], often: 'balanced', multiboard: 4, opengrid: 5 },
  Lbracket: { skadis: ['balanced', 'hook-tab', 'top'], often: 'balanced', multiboard: 5, opengrid: 5 },
  shelfLip: { skadis: ['top'], often: 'top', multiboard: 4, opengrid: 5 },
  pegPlate: { skadis: ['balanced', 'hook-tab', 'top'], often: 'balanced', multiboard: 5, opengrid: 5 },
  toolHolder: { skadis: ['balanced', 'hook-tab', 'top'], often: 'balanced', multiboard: 4, opengrid: 5 },
  phoneWedge: { skadis: ['balanced', 'hook-tab', 'top'], often: 'balanced', multiboard: 2, opengrid: 2 },
  solidBox80x50x30: { skadis: ['balanced', 'hook-tab', 'top'], often: 'balanced', multiboard: 4, opengrid: 4 },
  slab100x20x60: { skadis: ['balanced', 'hook-tab', 'top'], often: 'balanced', multiboard: 5, opengrid: 4 },
  trayDivider200x150x30: { skadis: ['hook-tab', 'top'], often: 'hook-tab', multiboard: 4, opengrid: 4 },
  scoopBin: { skadis: ['balanced', 'hook-tab', 'top'], often: 'balanced', multiboard: 5, opengrid: 4 },
  gussetShelf: { skadis: ['balanced', 'hook-tab', 'top'], often: 'balanced', multiboard: 1, opengrid: 1 },
  'sample:planter': { skadis: ['balanced', 'hook-tab', 'all-rows', 'top'], often: 'balanced', multiboard: 5, opengrid: 4 },
  'sample:headphone-hanger': { skadis: ['balanced', 'hook-tab', 'all-rows', 'top'], often: 'balanced', multiboard: 4, opengrid: 4 },
  'sample:tray': { skadis: ['balanced', 'hook-tab', 'top'], often: 'balanced', multiboard: 5, opengrid: 4 },
  penCupThick: { skadis: ['balanced', 'hook-tab', 'top'], often: 'balanced', multiboard: 4, opengrid: 2 },
  magazineFile: { skadis: ['balanced', 'hook-tab', 'all-rows', 'top'], often: 'balanced', multiboard: 5, opengrid: 5 },
  trayHandle: { skadis: ['balanced', 'hook-tab', 'top'], often: 'balanced', multiboard: 4, opengrid: 4 },
};

/** The Skadis cards whose top hooks leave no room for a lock plug, with the free length above them, mm. */
const NO_ROOM: Record<string, number> = {
  'sample:tray top': 2.5,
  'penCupThick hook-tab': 2.16,
  'penCupThick top': 2.16,
};

describe('placement/search: the 25 parts on every board (GF14)', () => {
  it('every board, the 25 parts: no two cards alike, the table as measured', async () => {
    const parts = [...(await zooParts()), ...(await holdOutParts())];
    expect(parts.map((p) => p.name).sort()).toEqual(Object.keys(TABLE).sort());
    const natural = POSES[0] as (typeof POSES)[number];
    expect(natural.name).toBe('natural');
    const got: typeof TABLE = {};
    const noRoom: Record<string, number> = {};
    let skadisCards = 0;
    let withRoom = 0;
    for (const part of parts) {
      const session = createSession();
      await session.load({ file: binaryStl(posed(part.mesh, natural.R, natural.t)).slice().buffer, name: 'part.stl' }, ctx());
      const back = await session.back({}, ctx());
      const plane = back.candidates[0]?.plane ?? { n: [0, 0, 0] as Vec3, d: 0 };
      const up = await session.up({ plane }, ctx());
      const frame = { plane, upM: up.candidates[0]?.u ?? ([0, 0, 0] as Vec3) };
      const mount = await session.setFrame({ ...frame, pad: null }, ctx());
      const silSat = await summedArea(mount.silhouette, NO_PACE);
      const results: Record<string, SuggestResult> = {};
      for (const systemId of ['skadis', 'multiboard', 'opengrid']) {
        const result = await session.suggest({ systemId, connectorId: 'auto', attach: 'auto', params: {}, frame }, ctx());
        results[systemId] = result;
        // The rule's postcondition: no card holds the same pieces in the same places as another.
        const L = systemOf(systemId)?.lattice as Points;
        const keys = result.suggestions.map((s) => sitesKey(L, s));
        for (const [a, ka] of keys.entries()) {
          for (const [b, kb] of keys.entries()) if (b > a) expect(alike(ka, kb), `${part.name} ${systemId}: cards ${a} and ${b}`).toBe(false);
        }
      }
      const skadis = results.skadis as SuggestResult;
      const system = systemOf('skadis');
      const def = system && connectorOf(system, skadis.connectorId);
      if (!system || !def) throw new Error('no Skadis hook');
      const p = effectiveParams(system, def, {}).params;
      for (const s of skadis.suggestions) {
        skadisCards++;
        if (s.lockFree !== undefined) {
          withRoom++;
          expect(s.lockFree, `${part.name} ${s.style}`).toBeGreaterThanOrEqual((def.lock?.minFree(p) ?? Infinity) - 1e-9);
          continue;
        }
        const frees = topLockFree(def, p, system.lattice as Points, s.placement, mount.silhouette, silSat).filter((f): f is number => f !== undefined);
        noRoom[`${part.name} ${s.style}`] = Math.round(Math.min(...frees) * 100) / 100;
      }
      const often = skadis.suggestions[autoLayout(skadis, 'often')];
      expect(often?.lockFree, `${part.name}: the card 'often' picks has room`).toBeDefined();
      got[part.name] = {
        skadis: skadis.suggestions.map((s) => s.style as string),
        often: often?.style as string,
        multiboard: results.multiboard?.suggestions.length ?? -1,
        opengrid: results.opengrid?.suggestions.length ?? -1,
      };
    }
    expect(got).toEqual(TABLE);
    expect([skadisCards, withRoom]).toEqual([71, 68]);
    expect(noRoom).toEqual(NO_ROOM);
  }, 120_000);
});
