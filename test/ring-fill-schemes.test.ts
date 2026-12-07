import { describe, expect, it } from 'vitest';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { adoptScheme, cleanScheme, exportScheme, importScheme, LEGACY_COLORS_KEY, loadSchemes, SCHEMES_KEY, ACTIVE_SCHEME_KEY, uniqueName, type ColorScheme } from '../src/io/color-schemes';
import { addRing } from '../src/editor/sketch';
import { Molecule } from '../src/model/molecule';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';

const style = STYLES[0];
const render = (m: Molecule) => renderBody(m, { style, colors: 'mono', dativeArrows: true });

function benzeneRing(): { m: Molecule; ring: number[] } {
  const m = new Molecule();
  addRing(m, 6, { center: { x: 0, y: 0 } });
  return { m, ring: m.rings()[0] };
}

describe('ring fills', () => {
  it('fills a ring under the bonds and replaces an earlier fill of the same ring', () => {
    const { m, ring } = benzeneRing();
    m.setRingFill(ring, '#dbeafe');
    m.setRingFill([...ring].reverse(), '#dcfce7');
    expect(m.ringFills.size).toBe(1);
    const svg = render(m);
    expect(svg).toMatch(/class="ring-fill"[^>]*fill="#dcfce7"/);
    // The fill comes before (under) the first bond line.
    expect(svg.indexOf('ring-fill')).toBeLessThan(svg.indexOf('<line'));
    m.setRingFill(ring, undefined);
    expect(m.ringFills.size).toBe(0);
  });
  it('round-trips through .csz, and goes along with copies', () => {
    const { m, ring } = benzeneRing();
    m.setRingFill(ring, '#FEF3C7');
    const back = parseCsz(serializeCsz(m)).molecule;
    const f = [...back.ringFills.values()][0];
    expect(f.color).toBe('#fef3c7');
    expect(back.ringFillOf(ring)).toBeDefined();
    expect(m.clone().ringFills.size).toBe(1);
    expect(m.subset(ring).ringFills.size).toBe(1);
    expect(m.subset(ring.slice(1)).ringFills.size).toBe(0);
    const merged = new Molecule();
    merged.merge(m, 5, 0);
    const mf = [...merged.ringFills.values()][0];
    expect(mf.atoms.every((id) => merged.atoms.has(id))).toBe(true);
  });
  it('disappears when a ring atom is deleted, and is not drawn when a ring bond is removed', () => {
    const { m, ring } = benzeneRing();
    m.setRingFill(ring, '#dbeafe');
    m.removeBond(m.bondBetween(ring[0], ring[1])!.id);
    expect(render(m)).not.toMatch(/ring-fill/);
    m.removeAtom(ring[2]);
    expect(m.ringFills.size).toBe(0);
  });
});

function memoryStorage(init: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(init));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k: string) => data.get(k) ?? null,
    key: (i: number) => [...data.keys()][i] ?? null,
    removeItem: (k: string) => void data.delete(k),
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe('own colour schemes', () => {
  it('cleans names and colours', () => {
    expect(cleanScheme({ name: '  Group  ', colors: { O: '#AA0000', Xx1: '#000000', N: 'blue' } })).toEqual({ name: 'Group', colors: { O: '#aa0000' } });
    expect(cleanScheme({ name: '', colors: {} })).toBeNull();
  });
  it('turns the colours saved before schemes existed into "My colours", once', () => {
    const st = memoryStorage({ [LEGACY_COLORS_KEY]: JSON.stringify({ O: '#00aa00' }) });
    const list = loadSchemes(st);
    expect(list).toEqual([{ name: 'My colours', colors: { O: '#00aa00' } }]);
    expect(st.getItem(LEGACY_COLORS_KEY)).toBeNull();
    expect(st.getItem(ACTIVE_SCHEME_KEY)).toBe('My colours');
    expect(JSON.parse(st.getItem(SCHEMES_KEY)!)).toHaveLength(1);
    expect(loadSchemes(st)).toHaveLength(1);
  });
  it('adopts a scheme from a file: same name and colours = same scheme, else a new name', () => {
    const list: ColorScheme[] = [{ name: 'Lab', colors: { O: '#aa0000' } }];
    expect(adoptScheme(list, { name: 'Lab', colors: { O: '#aa0000' } })).toBe(list[0]);
    expect(adoptScheme(list, { name: 'Lab', colors: { O: '#00aa00' } }).name).toBe('Lab 2');
    expect(list).toHaveLength(2);
    expect(uniqueName(list, 'Lab')).toBe('Lab 3');
  });
  it('exports and imports a scheme file', () => {
    const s = { name: 'Paper', colors: { N: '#1e40af', O: '#b91c1c' } };
    expect(importScheme(exportScheme(s))).toEqual(s);
    expect(() => importScheme('{"format":"csz"}')).toThrow(/Not a CSZ colour scheme/);
  });
  it('travels with the drawing in the .csz settings', () => {
    const m = new Molecule();
    m.addAtom('O', 0, 0);
    const scheme = { name: 'Paper', colors: { O: '#b91c1c' } };
    const { settings } = parseCsz(serializeCsz(m, { colors: 'jmol', colorScheme: scheme }));
    expect(cleanScheme(settings!.colorScheme)).toEqual(scheme);
  });
});
