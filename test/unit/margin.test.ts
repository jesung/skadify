// supportMargin (DESIGN §6.12, owner decision 32): the narrowing a print orientation calls for, from the frame alone.
import { describe, expect, it } from 'vitest';
import { supportMargin } from '../../src/build/margin';
import { SUPPORT_MARGIN } from '../../src/geom/tolerances';
import { frameOf } from '../../src/analysis/mountFrame';
import { connectorOf, systemOf } from '../../src/systems/registry';
import type { ConnectorDef } from '../../src/systems/types';

const defOf = (systemId: string, connectorId: string): ConnectorDef => {
  const system = systemOf(systemId);
  const def = system && connectorOf(system, connectorId);
  if (!def) throw new Error(`no ${connectorId}`);
  return def;
};
const HOOK = defOf('skadis', 'skadis.hook');
const SLOT = defOf('multiboard', 'multiboard.slot');
/** An upright file: the back faces −Y_M, up is +Z_M. */
const UPRIGHT = frameOf({ n: [0, -1, 0], d: 10 }, [0, 0, 1], [0, 0, 0]);
/** A file lying on its back: the back faces −Z_M (down), up is +Y_M. As in the file the hooks point up: no widening. */
const LYING = frameOf({ n: [0, 0, -1], d: 10 }, [0, 1, 0], [0, 0, 0]);
/** A file lying on its side: the back faces −Y_M, up is +X_M. As in the file, supports touch the hooks' sides. */
const ON_SIDE = frameOf({ n: [0, -1, 0], d: 10 }, [1, 0, 0], [0, 0, 0]);

describe('supportMargin', () => {
  it('is 0.4 on its side and as a file lying on its side stands, 0 as hung and as an upright or back-down file stands, for the Skadis hook', () => {
    expect(SUPPORT_MARGIN).toBe(0.4);
    expect(supportMargin(HOOK, UPRIGHT, 'on-side')).toBe(SUPPORT_MARGIN);
    expect(supportMargin(HOOK, UPRIGHT, 'as-hung')).toBe(0);
    expect(supportMargin(HOOK, UPRIGHT, 'original')).toBe(0);
    expect(supportMargin(HOOK, LYING, 'as-hung')).toBe(0);
    expect(supportMargin(HOOK, LYING, 'original')).toBe(0);
    expect(supportMargin(HOOK, ON_SIDE, 'original')).toBe(SUPPORT_MARGIN);
    expect(supportMargin(HOOK, ON_SIDE, 'as-hung')).toBe(0);
  });
  it('is 0 in every orientation for a slot connector (printRule any)', () => {
    for (const o of ['original', 'on-side', 'as-hung'] as const) expect(supportMargin(SLOT, UPRIGHT, o)).toBe(0);
  });
});
