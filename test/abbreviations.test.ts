import { describe, expect, it } from 'vitest';
import { analyse, expandAbbreviations, loadRDKit } from '../src/chem/rdkit';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { fromMolfileV3000, toMolfileV3000 } from '../src/io/molfile';
import { ABBREVIATIONS, attachmentElement, findAbbreviation } from '../src/model/abbreviations';
import { formula, isOverValent } from '../src/model/chemistry';
import { Molecule } from '../src/model/molecule';
import { groupLabel, renderSvgDocument } from '../src/render/render';
import { STYLES } from '../src/render/style';

/** Benzene with one substituent drawn as a group abbreviation at the right-hand carbon. */
function phenyl(abbr: string, left = false): { mol: Molecule; groupId: number } {
  const mol = new Molecule();
  const ring = [0, 1, 2, 3, 4, 5].map((i) => mol.addAtom('C', Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)));
  ring.forEach((a, i) => mol.addBond(a.id, ring[(i + 1) % 6].id, i % 2 ? 1 : 2));
  const attach = left ? ring[3] : ring[0];
  const g = mol.addAtom(attachmentElement(findAbbreviation(abbr)!), attach.x + (left ? -1 : 1), 0, { abbr });
  mol.addBond(attach.id, g.id);
  return { mol, groupId: g.id };
}

describe('group abbreviations', () => {
  it('have formulas that match their structures (checked with RDKit)', async () => {
    const R = await loadRDKit();
    for (const a of ABBREVIATIONS) {
      // The group bonded to H is the free molecule: formula + H.
      const rd = R.get_mol(`[H]${a.smiles}`)!;
      expect(rd, a.label).not.toBeNull();
      const d = JSON.parse(rd.get_descriptors());
      rd.delete();
      const m = new Molecule();
      m.addAtom(attachmentElement(a), 0, 0, { abbr: a.label });
      expect(formula(m).mw, a.label).toBeCloseTo(d.amw, 1); // CSZ uses the CIAAW 2021/2024 weights, RDKit older ones
    }
  });
  it('find labels case-insensitively and know the attachment atom', () => {
    expect(findAbbreviation('ome')?.label).toBe('OMe');
    expect(findAbbreviation('TBS')?.label).toBe('TBS');
    expect(attachmentElement(findAbbreviation('TMS')!)).toBe('Si');
    expect(attachmentElement(findAbbreviation('Ph')!)).toBe('C');
    expect(attachmentElement(findAbbreviation('NO2')!)).toBe('N');
  });
  it('count fully in formula and mass: anisole drawn as Ph–OMe ring', () => {
    const { mol } = phenyl('OMe');
    expect(formula(mol).formula).toBe('C7H8O');
    expect(formula(phenyl('CO2Me').mol).formula).toBe('C8H8O2');
    expect(formula(phenyl('TMS').mol).formula).toBe('C9H14Si');
  });
  it('allow exactly one bond', () => {
    const { mol, groupId } = phenyl('Me');
    expect(isOverValent(mol, mol.atom(groupId))).toBe(false);
    const extra = mol.addAtom('C', 3, 1);
    mol.addBond(groupId, extra.id);
    expect(isOverValent(mol, mol.atom(groupId))).toBe(true);
  });
  it('expand to the full structure for SMILES and MOL export', async () => {
    const { mol } = phenyl('OMe');
    expect((await analyse(mol))!.smiles).toBe('COc1ccccc1');
    expect((await analyse(phenyl('NO2').mol))!.smiles).toBe('O=[N+]([O-])c1ccccc1');
    expect((await analyse(phenyl('Boc').mol))!.smiles).toBe('CC(C)(C)OC(=O)c1ccccc1');
    const full = await expandAbbreviations(mol);
    const back = fromMolfileV3000(toMolfileV3000(full));
    expect(back.atoms.size).toBe(8);
    expect(formula(back).formula).toBe('C7H8O');
    // The drawing itself is unchanged.
    expect([...mol.atoms.values()].filter((a) => a.abbr)).toHaveLength(1);
  });
  it('are written reversed when the bond comes from the right (MeO, MeO2C)', () => {
    const style = STYLES[0];
    const right = phenyl('OMe');
    expect(groupLabel(right.mol, right.mol.atom(right.groupId), style)!.text).toBe('OMe');
    const left = phenyl('OMe', true);
    expect(groupLabel(left.mol, left.mol.atom(left.groupId), style)!.text).toBe('MeO');
    const ester = phenyl('CO2Me', true);
    const svg = renderSvgDocument(ester.mol, { style, colors: 'mono', dativeArrows: true });
    expect(svg).toContain('<tspan>MeO</tspan><tspan dy=');
    const tbu = phenyl('tBu');
    expect(renderSvgDocument(tbu.mol, { style, colors: 'mono', dativeArrows: true })).toContain('<tspan font-style="italic">t</tspan><tspan>Bu</tspan>');
  });
  it('survive .csz round-trips', () => {
    const { mol, groupId } = phenyl('OTBS');
    const back = parseCsz(serializeCsz(mol)).molecule;
    expect(back.atom(groupId).abbr).toBe('OTBS');
    expect(serializeCsz(back)).toBe(serializeCsz(mol));
  });
});
