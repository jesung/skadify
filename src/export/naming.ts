// File names of the downloads (DESIGN §10.2). Pure: main may preview a name, the worker names the file.

const MAX_BASE = 80;

/** The input's file name without its last extension, sanitised to [A-Za-z0-9._-]; `model` when nothing is left. */
export function baseOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  const stem = dot > 0 ? fileName.slice(0, dot) : dot === 0 ? '' : fileName;
  const clean = stem
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, MAX_BASE)
    .replace(/[-.]+$/, '');
  return clean || 'model';
}

/** `<base>-<system>-<connector>.<ext>`, the connector's id less its system prefix: `bracket-skadis-hook.3mf`. */
export function exportName(fileName: string, systemId: string, connectorId: string, ext: '3mf' | 'stl'): string {
  const connector = connectorId.startsWith(`${systemId}.`) ? connectorId.slice(systemId.length + 1) : connectorId;
  return `${baseOf(fileName)}-${systemId}-${connector}.${ext}`;
}

/** The fit-test coupons' file (§7.7). */
export function couponName(systemId: string): string {
  return `skadify-fit-test-${systemId}.3mf`;
}
