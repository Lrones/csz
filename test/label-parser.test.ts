import { describe, expect, it } from 'vitest';
import { analyse, expandAbbreviations } from '../src/chem/rdkit';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { fromMolfileV3000, toMolfileV3000 } from '../src/io/molfile';
import { findAbbreviation, parsedLabel } from '../src/model/abbreviations';
import { formula, isOverValent } from '../src/model/chemistry';
import type { Seg } from '../src/model/label-parser';
import { Molecule } from '../src/model/molecule';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';

const text = (segs: Seg[]) => segs.map((s) => (s.kind === 'sub' ? `_${s.text}` : s.kind === 'sup' ? `^${s.text}` : s.text)).join('');
const anchor = (segs: Seg[]) => segs.filter((s) => s.anchor).map((s) => s.text).join('');

/** A carbon with the label on a second atom, as in a drawing. */
function withLabel(label: string): Molecule {
  const m = new Molecule();
  const c = m.addAtom('C', 0, 0);
  const g = findAbbreviation(label)!;
  const a = m.addAtom(g.smiles ? 'C' : 'C', 1, 0);
  a.abbr = g.label;
  m.addBond(c.id, a.id);
  return m;
}

describe('composite labels', () => {
  it('PPh2: P is the head, two phenyls, subscript 2, Ph2P from the right', () => {
    const p = parsedLabel('PPh2')!;
    expect(p.head).toBe('P');
    expect(p.formula).toEqual({ P: 1, C: 12, H: 10 });
    expect(p.maxBonds).toBe(1);
    expect(text(p.forward)).toBe('PPh_2');
    expect(text(p.backward)).toBe('Ph_2P');
    expect(anchor(p.forward)).toBe('P');
    expect(anchor(p.backward)).toBe('P');
  });
  it('reads chains, branches, prefixes and explicit multiple bonds', () => {
    expect(text(parsedLabel('CH2CH2OH')!.backward)).toBe('HOH_2CH_2C');
    expect(parsedLabel('CH2CH2OH')!.formula).toEqual({ C: 2, H: 5, O: 1 });
    expect(parsedLabel('C(CH3)3')!.formula).toEqual({ C: 4, H: 9 });
    expect(text(parsedLabel('C(CH3)3')!.backward)).toBe('(H_3C)_3C');
    expect(parsedLabel('P(tBu)2')!.formula).toEqual({ P: 1, C: 8, H: 18 });
    expect(parsedLabel('Ph2P')!.head).toBe('P');
    expect(parsedLabel('Me3Si')!.head).toBe('Si');
    expect(parsedLabel('CH=CH2')!.formula).toEqual({ C: 2, H: 3 });
    expect(parsedLabel('C≡CH')!.formula).toEqual({ C: 2, H: 1 });
    expect(parsedLabel('CH2CO2Me')!.formula).toEqual({ C: 3, H: 5, O: 2 });
    expect(parsedLabel('CH2Cl')!.formula).toEqual({ C: 1, H: 2, Cl: 1 });
  });
  it('an element symbol wins over a prefixed group: PtBu2 is platinum', () => {
    expect(parsedLabel('PtBu2')!.head).toBe('Pt');
    expect(parsedLabel('PtBu2')!.formula).toEqual({ Pt: 1, C: 8, H: 18 });
  });
  it('charges: ZnCl22+ and ZnCl_2^{2+} are the same group with total charge 2+', () => {
    for (const l of ['ZnCl22+', 'ZnCl_2^{2+}']) {
      const p = parsedLabel(l)!;
      expect(p.charge).toBe(2);
      expect(p.formula).toEqual({ Zn: 1, Cl: 2 });
      expect(text(p.forward)).toBe('ZnCl_2^2+');
    }
    expect(parsedLabel('NMe_3^+')!.charge).toBe(1);
    expect(parsedLabel('NMe_3^+')!.maxBonds).toBe(1);
    expect(parsedLabel('NMe3+')!.charge).toBe(3);
  });
  it('does not guess: wrong valences and unknown words stay free text', () => {
    for (const l of ['CH2O', 'CPh5', 'Nu', 'R1', 'L_{ax}', 'Polymer chain', 'pph2', 'C2H5']) expect(parsedLabel(l), l).toBeNull();
  });
  it('flags a head that its bonds do not saturate (COCH3 with one bond)', () => {
    const m = withLabel('COCH3');
    expect(isOverValent(m, [...m.atoms.values()][1])).toBe(true);
  });
  it('mass, formula and SMILES of a drawing with a composite label', async () => {
    const m = withLabel('PPh2');
    expect(formula(m).formula).toMatch(/C13H13P/);
    expect(isOverValent(m, [...m.atoms.values()][1])).toBe(false);
    const r = await analyse(await expandAbbreviations(m));
    expect(r!.smiles).toBe('CP(c1ccccc1)c1ccccc1');
  });
  it('renders the label with subscripts and keeps it through .csz and Molfile', async () => {
    const m = withLabel('CH2CH2OH');
    const svg = renderBody(m, { style: STYLES[0], colors: 'mono', dativeArrows: true });
    expect(svg).toContain('data-abbr="CH2CH2OH"');
    const back = parseCsz(serializeCsz(m)).molecule;
    expect([...back.atoms.values()][1].abbr).toBe('CH2CH2OH');
    const mol = fromMolfileV3000(toMolfileV3000(await expandAbbreviations(m)));
    expect(formula(mol).formula).toBe(formula(m).formula);
  });
});

describe('repeated chain units', () => {
  it('reads (CH2)_n inside a chain as n chain atoms', async () => {
    const { parsedLabel } = await import('../src/model/abbreviations');
    const p = parsedLabel('CH2(CH2)_8CH3')!;
    expect(p.formula).toEqual({ C: 10, H: 21 });
    expect(p.forward.map((s) => s.text).join('')).toBe('CH2(CH2)8CH3');
    expect(p.backward.map((s) => s.text).join('')).toBe('H3C(H2C)8H2C');
    // A one-bond branch with a count is still a branch.
    expect(parsedLabel('CH(CH3)_2')!.formula).toEqual({ C: 3, H: 7 });
  });
});
