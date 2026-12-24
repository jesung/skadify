// What may sit in this site's browser storage, as a test oracle for Flow A and the unit tests (owner decisions 2 and 28;
// DESIGN §2.2): one key, `skadify.settings.v1`, holding only the settings schema (with its last-change day) or exactly
// the remembering-off marker `{"remember":false}`, and never a file name or a dimension of the model. It checks the raw JSON, not the codec's sanitised reading of it, so a stray key cannot hide behind the codec.
import { ALLOWED_KEYS, SETTINGS_KEY } from '../src/app/settings.ts';

export interface Forbidden {
  /** File names the run used; each, and its name without the extension, must appear nowhere. */
  fileNames: readonly string[];
  /** The model's dimensions (mm or as written in the file); none may appear as a number or as text. */
  dimensions: readonly number[];
}

const keysProblems = (v: unknown, allowed: readonly string[], where: string): string[] => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return [`${where} is not an object`];
  return Object.keys(v)
    .filter((k) => !allowed.includes(k))
    .map((k) => `${where} has the key "${k}"`);
};

function schemaProblems(parsed: unknown): string[] {
  // The remembering-off marker (owner decision 28) is exactly {"remember":false}: nothing beside it, no other value.
  if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) && 'remember' in parsed) {
    const keys = keysProblems(parsed, ALLOWED_KEYS.marker, 'the marker');
    return [...keys, ...((parsed as Record<string, unknown>).remember !== false ? ['the marker is not false'] : [])];
  }
  const problems = keysProblems(parsed, ALLOWED_KEYS.top, 'the settings');
  if (problems.length > 0 || typeof parsed !== 'object' || parsed === null) return problems;
  const { board, use, fit, thickness, thicknessAsk, tips, changed } = parsed as Record<string, unknown>;
  const scalars = [
    board !== undefined && typeof board !== 'string' && 'board is not a string',
    use !== undefined && typeof use !== 'string' && 'use is not a string',
    thickness !== undefined && typeof thickness !== 'number' && 'thickness is not a number',
    thicknessAsk !== undefined && thicknessAsk !== 'off' && 'thicknessAsk is not "off"',
    // "Don't ask" stands only beside the thickness it was pressed for (L4c2b).
    thicknessAsk !== undefined && typeof thickness !== 'number' && 'thicknessAsk has no thickness',
    tips !== undefined && tips !== 'off' && 'tips is not "off"',
    changed !== undefined && typeof changed !== 'string' && 'changed is not a string',
  ].filter((p): p is string => p !== false);
  if (fit === undefined) return scalars;
  const fitProblems = keysProblems(fit, ALLOWED_KEYS.fit, 'fit');
  if (fitProblems.length > 0) return [...scalars, ...fitProblems];
  return [
    ...scalars,
    ...Object.entries(fit as Record<string, unknown>).flatMap(([b, f]) => {
      const keys = keysProblems(f, ALLOWED_KEYS.boardFit, `fit.${b}`);
      if (keys.length > 0) return keys;
      const { value, testedOn, spacing } = f as Record<string, unknown>;
      return [
        typeof value !== 'number' && `fit.${b}.value is not a number`,
        testedOn !== null && typeof testedOn !== 'string' && `fit.${b}.testedOn is not a string or null`,
        spacing !== undefined && typeof spacing !== 'number' && `fit.${b}.spacing is not a number`,
      ].filter((p): p is string => p !== false);
    }),
  ];
}

/** Every number in a parsed JSON value. */
const numbersIn = (v: unknown): number[] =>
  typeof v === 'number' ? [v] : typeof v === 'object' && v !== null ? Object.values(v).flatMap(numbersIn) : [];

/** Each written form of a non-integer dimension: as is, and to 1, 2 and 3 decimals. */
const dimensionTexts = (d: number): string[] =>
  Number.isInteger(d) ? [] : [...new Set([String(d), d.toFixed(1), d.toFixed(2), d.toFixed(3)])];

/**
 * The problems with a browser storage's entries (key → value): any key but `SETTINGS_KEY`; a value that is not JSON, or
 * has a key outside the schema at any level; a forbidden file name (or its stem) in any string, case-insensitive; a
 * forbidden dimension as any number, or as text anywhere in the value. Empty means clean.
 */
export function storageProblems(entries: Readonly<Record<string, string>>, forbidden: Forbidden): string[] {
  const problems: string[] = [];
  const names = forbidden.fileNames.flatMap((n) => [n, n.replace(/\.[^.]*$/, '')]).filter((n) => n.length > 0).map((n) => n.toLowerCase());
  for (const [key, value] of Object.entries(entries)) {
    const lowerKey = key.toLowerCase();
    for (const n of names) if (lowerKey.includes(n)) problems.push(`the key "${key}" holds the file name "${n}"`);
    if (key !== SETTINGS_KEY) {
      problems.push(`the key "${key}" is not ${SETTINGS_KEY}`);
    }
    const lower = value.toLowerCase();
    for (const n of names) if (lower.includes(n)) problems.push(`${key} holds the file name "${n}"`);
    for (const d of forbidden.dimensions) {
      for (const text of dimensionTexts(d)) if (value.includes(text)) problems.push(`${key} holds the dimension text "${text}"`);
    }
    if (key !== SETTINGS_KEY) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      problems.push(`${key} is not JSON`);
      continue;
    }
    problems.push(...schemaProblems(parsed));
    const numbers = numbersIn(parsed);
    for (const d of forbidden.dimensions) {
      if (numbers.some((x) => Math.abs(x - d) < 1e-6)) problems.push(`${key} holds the dimension ${d}`);
    }
  }
  return [...new Set(problems)];
}
