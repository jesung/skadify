// Download names (DESIGN §10.2).
import { describe, expect, it } from 'vitest';
import { baseOf, couponName, exportName } from '../../src/export/naming';

describe('export/naming (§10.2)', () => {
  it('<base>-<system>-<connector>.<ext>', () => {
    expect(exportName('bracket.stl', 'skadis', 'skadis.hook', '3mf')).toBe('bracket-skadis-hook.3mf');
    expect(exportName('bracket.3mf', 'skadis', 'skadis.hook', 'stl')).toBe('bracket-skadis-hook.stl');
  });

  it('drops the last extension and sanitises to [A-Za-z0-9._-]', () => {
    expect(baseOf('My part (v2).final.STL')).toBe('My-part-v2-.final');
    expect(baseOf('bracket')).toBe('bracket');
    expect(baseOf('Ünïcode → part.obj')).toBe('n-code-part');
    expect(baseOf(`${'a'.repeat(100)}.stl`)).toBe('a'.repeat(80));
    expect(baseOf('.stl')).toBe('model');
    expect(baseOf('')).toBe('model');
    expect(baseOf('---.stl')).toBe('model');
    expect(exportName('', 'skadis', 'skadis.hook', 'stl')).toBe('model-skadis-hook.stl');
  });

  it('names the coupons by system', () => {
    expect(couponName('skadis')).toBe('skadify-fit-test-skadis.3mf');
  });
});
