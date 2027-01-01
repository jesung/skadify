// The first load keeps clear of the later steps (DESIGN §3.4): from src/main.ts, following import declarations only,
// no module of the `steps` chunk is reached; the one way in is the `import()` in ui/LaterSteps.tsx. A static import of a
// later step from the first load would pull it, and the build's budget for index.html, back in; this names the file.
// (tools/check-dist.mjs checks the same of the built files; e2e/steps-chunk.spec.ts reads them.)
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = fileURLToPath(new URL('../../src/', import.meta.url));

/** The chunk's entry, the later steps' components, and the logic and copy only they use. */
const LATER = [
  'ui/steps/steps.tsx',
  'ui/steps/HooksStep.tsx',
  'ui/steps/HooksCompare.tsx',
  'ui/steps/HooksEdit.tsx',
  'ui/steps/LockNotes.tsx',
  'ui/steps/FitStep.tsx',
  'ui/SpacingFit.tsx',
  // The board thickness (L4c1): its control and its words; app/boardThickness.ts (the value) is in the first load.
  'ui/BoardThickness.tsx',
  'app/copy/boardThickness.ts',
  // The download card's "printed sideways with supports" button: its words.
  'app/copy/sideways.ts',
  // L4c2: reading a typed thickness, the pop-up and applying; none of it is in the first load.
  'app/boardThicknessAsk.ts',
  'ui/BoardThicknessAsk.tsx',
  // L4c2b: the pop-up of a return visit with a remembered thickness.
  'ui/BoardThicknessAgain.tsx',
  'ui/FitTest.tsx',
  'ui/FitAdjust.tsx',
  'ui/controls/SlotFit.tsx',
  'app/compare.ts',
  'app/hookEdit.ts',
  'app/layoutFacts.ts',
  'app/review.ts',
  'app/coupons.ts',
  'app/fit.ts',
  'app/copy/fitPanel.ts',
  'app/copy/fitTestPieces.ts',
  'app/copy/fitAdjust.ts',
  // What only the app's fit test shows, kept out of the /fit-test/ page too.
  'ui/FitTestNotes.tsx',
  'app/fitHole.ts',
  'app/copy/fitTestApp.ts',
  // Hook editing behind its seam (app/hookGround.ts): the editor, the undo history, the edit engine, the screen's words.
  'app/hookEditing.ts',
  'app/history.ts',
  'placement/edit.ts',
  'app/copy/hooksEdit.ts',
  // "Did you know?" on the after card (GF15): its component and its tips.
  'ui/GuidedTips.tsx',
  'app/copy/tips.ts',
  // Beta in the interface: the list of what has not been printed, and its tag.
  'app/copy/beta.ts',
  'ui/Beta.tsx',
];

const withoutComments = (code: string): string => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/**
 * The modules a file's import and re-export declarations load at run time: relative specifiers of code, without the
 * declarations TypeScript erases (`import type`, `export type`, and a list of `type` names only) and without `import()`.
 */
export function staticImportsOf(code: string): string[] {
  const pattern = /^\s*(import|export)\s+(type\s+)?(?:([\w*{}\s,$]+?)\s+from\s+)?['"]([^'"]+)['"]/gm;
  return [...withoutComments(code).matchAll(pattern)]
    .filter(([, , typeOnly, names]) => {
      if (typeOnly) return false;
      const list = /^\{([\s\S]*)\}$/.exec(names?.trim() ?? '')?.[1];
      return list === undefined || !list.split(',').filter((n) => n.trim()).every((n) => /^\s*type\s/.test(n));
    })
    .map((m) => m[4] ?? '')
    .filter((specifier) => specifier.startsWith('.') && !/\.(css|svg)(\?\w+)?$/.test(specifier.replace(/\?[\w-]+$/, '')) && !specifier.includes('?'));
}

function fileOf(from: string, specifier: string): string {
  const base = resolve(dirname(from), specifier);
  const found = [base, `${base}.ts`, `${base}.tsx`].find((f) => /\.tsx?$/.test(f) && existsSync(f));
  if (!found) throw new Error(`${relative(src, from)} imports ${specifier}, which is no file`);
  return found;
}

/** Every module reached from `entry` by import declarations, with the module that first imported it. */
function staticGraph(entry: string): Map<string, string> {
  const importer = new Map<string, string>([[entry, '']]);
  const queue = [entry];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    for (const specifier of staticImportsOf(readFileSync(file, 'utf8'))) {
      const to = fileOf(file, specifier);
      if (importer.has(to)) continue;
      importer.set(to, file);
      queue.push(to);
    }
  }
  return new Map([...importer].map(([file, from]) => [relative(src, file).split('\\').join('/'), from && relative(src, from).split('\\').join('/')]));
}

describe('the later steps stay out of the first load (DESIGN §3.4)', () => {
  it('reads import declarations as the bundler does: no erased types, no import()', () => {
    const code = [
      "import './lockdown';",
      "import { a, type B } from './a';",
      "import type { C } from './c';",
      "import { type D, type E } from './d';",
      "export { f } from './f';",
      "export type { G } from './g';",
      "import './x.css';",
      "import raw from './y.svg?raw';",
      "import { h } from 'preact';",
      "type Later = typeof import('./lazy');",
      "void import('./lazy');",
      "// import { z } from './z';",
    ].join('\n');
    expect(staticImportsOf(code)).toEqual(['./lockdown', './a', './f']);
  });

  const first = staticGraph(resolve(src, 'main.ts'));
  const later = staticGraph(resolve(src, 'ui/steps/steps.tsx'));

  it('walks the app: the frame is in the first load', () => {
    for (const file of ['ui/App.tsx', 'ui/Guided.tsx', 'ui/LaterSteps.tsx', 'app/flow.ts', 'app/store.ts', 'app/controller.ts', 'ui/steps/SideStep.tsx']) {
      expect([...first.keys()], file).toContain(file);
    }
  });

  it.each(LATER)('%s is not reached from main.ts by import declarations', (file) => {
    expect(existsSync(resolve(src, file)), `${file} exists`).toBe(true);
    expect(first.has(file) ? `imported by ${first.get(file)}` : 'not imported').toBe('not imported');
  });

  it.each(LATER)('%s is in the chunk: reached from ui/steps/steps.tsx', (file) => {
    expect([...later.keys()]).toContain(file);
  });

  it('the one way in is the import() in ui/LaterSteps.tsx', () => {
    const importers = [...first.keys()].filter((file) => /\bimport\(\s*['"][^'"]*steps\/steps['"]\s*\)/.test(withoutComments(readFileSync(resolve(src, file), 'utf8')).replace(/typeof\s+import\(/g, 'typeof (')));
    expect(importers).toEqual(['ui/LaterSteps.tsx']);
  });
});
