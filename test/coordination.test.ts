import { describe, expect, it } from 'vitest';
import { smilesToMolecule } from '../src/chem/rdkit';
import { layoutCoordinationCentres, metallacyclopropanesToEta2, ML_LABELLED } from '../src/model/coordination';
import { Molecule } from '../src/model/molecule';
import { renderBody } from '../src/render/render';
import { STYLES } from '../src/render/style';

const deg = (m: Molecule, from: number, to: { x: number; y: number }) =>
  Math.round(((Math.atan2(to.y - m.atom(from).y, to.x - m.atom(from).x) * 180) / Math.PI + 360) % 360);

function metalOf(m: Molecule, el: string) {
  return [...m.atoms.values()].find((a) => a.el === el)!;
}

describe('coordination centres from SMILES', () => {
  it('puts four ligands square planar on the axes with the template bond length', () => {
    const m = new Molecule();
    const pt = m.addAtom('Pt', 0, 0);
    for (const d of [10, 70, 200, 250]) {
      const r = (d * Math.PI) / 180;
      m.addBond(pt.id, m.addAtom('Cl', Math.cos(r) * 0.7, Math.sin(r) * 0.7).id);
    }
    layoutCoordinationCentres(m);
    const dirs = m.neighbors(pt.id).map((a) => deg(m, pt.id, a)).sort((p, q) => p - q);
    expect(dirs).toEqual([0, 90, 180, 270]);
    for (const a of m.neighbors(pt.id)) expect(Math.hypot(a.x, a.y)).toBeCloseTo(ML_LABELLED, 5);
  });

  it('draws an octahedral complex like the template, with wedges and hashes from the metal', async () => {
    const m = (await smilesToMolecule('N->[Co](<-N)(<-N)(Cl)(Cl)Cl'))!;
    const co = metalOf(m, 'Co');
    const dirs = m.neighbors(co.id).map((a) => deg(m, co.id, a)).sort((p, q) => p - q);
    expect(dirs).toEqual([30, 90, 150, 210, 270, 330]);
    const stereo = m.bondsOf(co.id).map((b) => b.stereo).sort();
    expect(stereo).toEqual(['hash', 'hash', 'none', 'none', 'wedge', 'wedge']);
    for (const b of m.bondsOf(co.id)) {
      if (b.stereo === 'none') continue;
      // Narrow end at the metal: atom a of a covalent bond, the acceptor b of a dative one.
      expect(b.kind === 'dative' ? b.b : b.a).toBe(co.id);
    }
  });

  it('keeps a chelate ring on two neighbouring (cis) positions', async () => {
    const m = (await smilesToMolecule('C1CCC[Pt]1(Cl)Cl'))!;
    const pt = metalOf(m, 'Pt');
    const ring = m.neighbors(pt.id).filter((a) => a.el === 'C');
    const cls = m.neighbors(pt.id).filter((a) => a.el === 'Cl');
    const a = Math.abs(deg(m, pt.id, ring[0]) - deg(m, pt.id, ring[1]));
    expect([90, 270]).toContain(a);
    for (const c of cls) expect(deg(m, pt.id, c) % 90).toBe(0);
    for (const c of ring) expect(deg(m, pt.id, c) % 90).toBe(0);
    // Ring bonds stay about one bond long.
    for (const b of m.bonds.values()) {
      if (m.atom(b.a).el === 'C' && m.atom(b.b).el === 'C') {
        expect(Math.hypot(m.atom(b.a).x - m.atom(b.b).x, m.atom(b.a).y - m.atom(b.b).y)).toBeGreaterThan(0.85);
      }
    }
  });

  it('draws a bridged dimer (Al2Cl6) with both rings bonds in the plane and the terminal ligands wedged', async () => {
    const m = (await smilesToMolecule('Cl[Al-]1(Cl)[Cl+][Al-](Cl)(Cl)[Cl+]1'))!;
    const al = [...m.atoms.values()].filter((a) => a.el === 'Al');
    expect(Math.abs(al[0].y - al[1].y)).toBeLessThan(1e-6);
    for (const x of al) {
      const st = m.bondsOf(x.id).map((b) => b.stereo).sort();
      expect(st).toEqual(['hash', 'none', 'none', 'wedge']);
    }
  });

  it('turns a metallacyclopropane into an η2 bond to a double bond', async () => {
    const m = (await smilesToMolecule('O=C1O[Ni]1(P)P'))!;
    const ni = metalOf(m, 'Ni');
    expect(m.haptics.size).toBe(1);
    const h = [...m.haptics.values()][0];
    expect(h.metal).toBe(ni.id);
    expect(m.bondBetween(h.atoms[0], h.atoms[1])!.order).toBe(2);
    // η line horizontal, the two phosphanes on the other side, one above the other.
    const c = m.centroid(h.atoms);
    expect(Math.abs(c.y - ni.y)).toBeLessThan(1e-6);
    const ps = m.neighbors(ni.id);
    expect(ps.every((p) => Math.sign(p.x - ni.x) === -Math.sign(c.x - ni.x))).toBe(true);
    expect(Math.abs(ps[0].x - ps[1].x)).toBeLessThan(1e-6);
  });

  it('does not change a dative η2 pair with one covalent bond', () => {
    const m = new Molecule();
    const pt = m.addAtom('Pt', 0, 0);
    const a = m.addAtom('C', 1, -0.5);
    const b = m.addAtom('C', 1, 0.5);
    m.addBond(a.id, b.id);
    m.addBond(pt.id, a.id);
    m.addBond(b.id, pt.id, 1, { kind: 'dative' });
    metallacyclopropanesToEta2(m);
    expect(m.haptics.size).toBe(0);
  });

  it('draws a dative bond in perspective as a wedge with an arrowhead at the metal', () => {
    const m = new Molecule();
    const co = m.addAtom('Co', 0, 0);
    const n = m.addAtom('N', 1.4, 0.8);
    m.addBond(n.id, co.id, 1, { kind: 'dative', stereo: 'wedge' });
    const o = { style: STYLES[0], colors: 'mono' as const };
    const arrows = renderBody(m, { ...o, dativeArrows: true }).match(/<path d="M[^"]*Z" fill/g) ?? [];
    const plain = renderBody(m, { ...o, dativeArrows: false }).match(/<path d="M[^"]*Z" fill/g) ?? [];
    expect(arrows.length).toBe(2); // arrowhead + wedge
    expect(plain.length).toBe(1); // wedge only
  });
});
