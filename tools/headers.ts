// dist/_headers as Cloudflare's static assets and Netlify read it (DESIGN §12.2): shared by tools/serve-dist.mjs,
// which applies it, and tools/verify-live.mjs, which checks a host applies it.

export interface HeaderRule {
  pattern: RegExp;
  /** [name, value] sets the header; [name, null] removes it ("! Name"). */
  ops: [string, string | null][];
}

/**
 * An unindented line is a path pattern ("*" matches anything); the indented lines under it set "Name: value" or
 * remove "! Name". Every block whose pattern matches applies, in file order, so later blocks override earlier ones.
 */
export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of text.split('\n')) {
    const entry = line.trim();
    if (!entry || entry.startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      const pattern = entry.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
      rules.push({ pattern: new RegExp(`^${pattern}$`), ops: [] });
      continue;
    }
    const rule = rules.at(-1);
    if (!rule) throw new Error(`_headers: header line before any path: ${line}`);
    if (entry.startsWith('!')) {
      rule.ops.push([entry.slice(1).trim(), null]);
    } else {
      const colon = entry.indexOf(':');
      rule.ops.push([entry.slice(0, colon).trim(), entry.slice(colon + 1).trim()]);
    }
  }
  return rules;
}

/** The headers `rules` give a request path, by name as first written: { 'Cache-Control': 'no-cache', … }. */
export function headersFor(rules: readonly HeaderRule[], pathname: string): Record<string, string> {
  const headers = new Map<string, [string, string]>();
  for (const { pattern, ops } of rules) {
    if (!pattern.test(pathname)) continue;
    for (const [name, value] of ops) {
      if (value === null) headers.delete(name.toLowerCase());
      else headers.set(name.toLowerCase(), [name, value]);
    }
  }
  return Object.fromEntries(headers.values());
}
