// The static import graph of the built files, read from their text (DESIGN §2.2): the script a
// page starts from and which module it evaluates first. Pure: check-dist.mjs gives it the files,
// and the site plugin checks on every build that this reading agrees with the bundler's own
// import lists.
import { posix } from 'node:path';

const IMPORT = /\s*(?:\/\*[\s\S]*?\*\/\s*)*import\s*(?:[\w$*{}\s,]+?\s*from\s*)?(["'`])([^"'`]+)\1\s*;?/y;

/** Specifiers of the import declarations a chunk starts with, in order: `import "x"`, `import {…} from "x"`,
 *  `import * as n from "x"`, `import d, {…} from "x"`, each optionally preceded by block comments. Stops at the
 *  first statement that is not one (`import(`, `import.meta`, code). */
export function staticImports(code: string): string[] {
  const pattern = new RegExp(IMPORT.source, IMPORT.flags);
  const specifiers: string[] = [];
  for (let match = pattern.exec(code); match !== null; match = pattern.exec(code)) {
    specifiers.push(match[2] ?? '');
  }
  return specifiers;
}

/** An attribute's value in a start tag, quoted either way or unquoted, with HTML entities decoded. */
export function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  const raw = m?.[1] ?? m?.[2] ?? m?.[3];
  return raw?.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
}

/**
 * The `src` of a built page's only script, a module script: the root of the page's static graph. Any other
 * script is a problem. A classic one runs while the page is parsed, before every module script and so before
 * the lockdown chunk; a second module script is a second graph. The type is read as the browser reads it,
 * trimmed and in any case.
 */
export function entryScript(html: string): { src: string } | { problem: string } {
  const tags = [...html.matchAll(/<script\b[^>]*>/gi)].map(([tag]) => tag);
  const tag = tags.length === 1 ? tags[0] : undefined;
  const src = tag === undefined ? undefined : attr(tag, 'src');
  if (tag === undefined || attr(tag, 'type')?.trim().toLowerCase() !== 'module' || src === undefined) {
    return { problem: `expected one script, a module script with a src; found ${tags.join(' ') || 'none'}` };
  }
  return { src };
}

/** posix: the dist-relative path that `specifier` names from the dist-relative file `fromFile`. */
export function resolveIn(fromFile: string, specifier: string): string {
  return posix.join(posix.dirname(fromFile), specifier);
}

/** ES module evaluation order of `entry`'s static graph: depth-first, imports in declaration order, a module
 *  after its imports, each module once (a module already being visited is skipped, as ESM does on a cycle). */
export function evaluationOrder(entry: string, read: (file: string) => string): string[] {
  const order: string[] = [];
  const visited = new Set<string>();
  const visit = (file: string): void => {
    if (visited.has(file)) return;
    visited.add(file);
    for (const specifier of staticImports(read(file))) visit(resolveIn(file, specifier));
    order.push(file);
  };
  visit(entry);
  return order;
}
