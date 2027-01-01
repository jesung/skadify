// The registry (DESIGN §7.1): systems in menu order, the global user params, and the params a connector is built from.
import { EDGE_MARGIN, MIN_WALL } from '../geom/tolerances';
import { MULTIBOARD, OPENGRID } from './multiconnect';
import { SKADIS } from './skadis';
import type { ConnectorDef, MountSystem, ParamDef, Params } from './types';

/** Every system, in menu order (§7.1): Skadis, then the Multiconnect-compatible slot's two boards (Beta). */
export const SYSTEMS: readonly MountSystem[] = [SKADIS, MULTIBOARD, OPENGRID];

/** The global user params (§6, §7.1 "Printer fit"). */
export const GLOBAL_PARAMS: ParamDef[] = [
  { key: 'edgeMargin', label: 'Edge margin', unit: 'mm', default: EDGE_MARGIN, min: 1, max: 10, step: 0.5, evidence: 'original', cite: 'Distance from a connector to the edge of the flat area', group: 'advanced', scope: 'shareable' },
  { key: 'minWall', label: 'Minimum wall', unit: 'mm', default: MIN_WALL, min: 0.8, max: 4, step: 0.1, evidence: 'b', cite: 'SK 2.6, franpoli', group: 'advanced', scope: 'shareable' },
  { key: 'fitXy', label: 'Printer fit', unit: 'mm', default: 0, min: -0.2, max: 0.4, step: 0.025, evidence: 'original', cite: 'Set by the fit test', group: 'fit', scope: 'shareable' },
];

export function systemOf(id: string): MountSystem | undefined {
  return SYSTEMS.find((s) => s.id === id);
}

export function connectorOf(system: MountSystem, id: string): ConnectorDef | undefined {
  return system.connectors.find((c) => c.id === id);
}

/** §6.8 step 6: the system's first connector that is not `planned`. */
export function firstConnector(system: MountSystem): ConnectorDef | undefined {
  return system.connectors.find((c) => c.status !== 'planned');
}

/**
 * The params a connector is built and placed with: the defaults of the global, system and connector params, then the
 * overrides for known keys (each clamped to its range, and listed when it was), then the connector's constraints. `fitXy` is applied by the connector to its `fitScaled`
 * clearances.
 */
export function effectiveParams(system: MountSystem, connector: ConnectorDef, overrides: Params): { params: Params; clamped: string[] } {
  const defs = [...GLOBAL_PARAMS, ...system.params, ...connector.params];
  const params: Params = {};
  for (const d of defs) params[d.key] = d.default;
  const clamped: string[] = [];
  for (const d of defs) {
    const v = overrides[d.key];
    if (v === undefined || !Number.isFinite(v)) continue;
    params[d.key] = Math.min(d.max, Math.max(d.min, v));
    if (params[d.key] !== v) clamped.push(d.key);
  }
  const done = connector.constrain(params);
  return { params: done.params, clamped: [...clamped, ...done.clamped.filter((k) => !clamped.includes(k))] };
}
