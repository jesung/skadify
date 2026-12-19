import { describe, expect, it } from 'vitest';
import { entryScript, evaluationOrder, resolveIn, staticImports } from '../../tools/dist-graph';

/** A dist/ in memory: dist-relative path → code. */
function reader(files: Record<string, string>): (file: string) => string {
  return (file) => {
    const code = files[file];
    if (code === undefined) throw new Error(`no file ${file}`);
    return code;
  };
}

describe('tools/dist-graph', () => {
  it('reads the import declarations a chunk starts with, in order', () => {
    expect(
      staticImports('import"./a.js";import{b as c,d}from"./b.js";import*as e from"./e.js";import f,{g}from"./f.js";f();'),
    ).toEqual(['./a.js', './b.js', './e.js', './f.js']);
    expect(staticImports('/*! licence */import"./a.js";')).toEqual(['./a.js']);
  });

  it('stops at the first statement that is not an import declaration', () => {
    expect(staticImports('import"./a.js";const x=1;import"./late.js";')).toEqual(['./a.js']);
    expect(staticImports('import("./lazy.js");import"./a.js";')).toEqual([]);
    expect(staticImports('import.meta.url;')).toEqual([]);
  });

  it('finds the module script a page starts from', () => {
    expect(entryScript('<head><script type="module" crossorigin src="./assets/index-x.js"></script></head>')).toEqual({
      src: './assets/index-x.js',
    });
    // The browser trims the type and ignores its case: this is a module script too.
    expect(entryScript('<script type=" Module " src="../assets/p.js"></script>')).toEqual({ src: '../assets/p.js' });
  });

  it('refuses a page with any other script: a classic one runs before every module script', () => {
    for (const html of [
      '<script src="../early.js"></script><script type="module" src="./assets/index-x.js"></script>',
      '<script type="module" src="./assets/index-x.js"></script><script src="./late.js"></script>',
      '<SCRIPT src="./a.js"></SCRIPT>',
      '<script type="text/javascript" src="./a.js"></script>',
      '<script type="module">import "./a.js";</script>',
      '<script type="module" src="./a.js"></script><script type="module" src="./b.js"></script>',
      '<p>no script</p>',
    ]) {
      expect(entryScript(html), html).toHaveProperty('problem');
    }
  });

  it('resolves a specifier against the dist-relative file that names it', () => {
    expect(resolveIn('assets/index-x.js', './lockdown-y.js')).toBe('assets/lockdown-y.js');
    expect(resolveIn('privacy/index.html', '../assets/p.js')).toBe('assets/p.js');
  });

  it('evaluates a module after its imports, in declaration order', () => {
    const read = reader({
      'assets/index.js': 'import"./lockdown.js";import{h}from"./app.js";h();',
      'assets/lockdown.js': 'delete globalThis.x;',
      'assets/app.js': 'export const h=()=>{};',
    });
    expect(evaluationOrder('assets/index.js', read)).toEqual(['assets/lockdown.js', 'assets/app.js', 'assets/index.js']);
  });

  it('puts a hoisted shared chunk ahead of lockdown code inlined after it', () => {
    // The negative build's shape: preact's chunk imported first, lockdown's code inline below.
    const read = reader({
      'assets/index.js': 'import{h}from"./app.js";delete globalThis.x;h();',
      'assets/app.js': 'export const h=()=>{};',
    });
    expect(evaluationOrder('assets/index.js', read)[0]).toBe('assets/app.js');
  });

  it('evaluates a shared import once, before its first importer', () => {
    const read = reader({
      'index.js': 'import"./a.js";import"./b.js";',
      'a.js': 'import"./c.js";',
      'b.js': 'import"./c.js";',
      'c.js': '',
    });
    expect(evaluationOrder('index.js', read)).toEqual(['c.js', 'a.js', 'b.js', 'index.js']);
  });

  it('terminates on a cycle, skipping the module being visited as ESM does', () => {
    const read = reader({ 'a.js': 'import"./b.js";', 'b.js': 'import"./a.js";' });
    expect(evaluationOrder('a.js', read)).toEqual(['b.js', 'a.js']);
  });
});
