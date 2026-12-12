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

describe('reference check R13, R15, R17', () => {
  it('draws a platinacyclobutanone as a square', async () => {
    const m = (await smilesToMolecule('O=C1C([Cs])C([Cs])[Pt]1([Rb])[Rb]'))!;
    const pt = metalOf(m, 'Pt');
    const ring = m.rings().find((r) => r.length === 4 && r.includes(pt.id))!;
    const i = ring.indexOf(pt.id);
    const [d1, x, d2] = [1, 2, 3].map((k) => m.atom(ring[(i + k) % 4]));
    expect(x.x).toBeCloseTo(d1.x + d2.x - pt.x, 6);
    expect(x.y).toBeCloseTo(d1.y + d2.y - pt.y, 6);
    const dot = (d1.x - pt.x) * (d2.x - pt.x) + (d1.y - pt.y) * (d2.y - pt.y);
    expect(Math.abs(dot)).toBeLessThan(1e-6);
  });

  it('ends an η2 line before the double bond it points at', async () => {
    const m = (await smilesToMolecule('O=C1O[Ni]1([Fr])[Fr]'))!;
    expect(m.haptics.size).toBe(1);
    const h = [...m.haptics.values()][0];
    const o = { style: STYLES[0], colors: 'mono' as const, dativeArrows: true };
    const svg = renderBody(m, o);
    const k = STYLES[0].bondLength;
    const mid = m.centroid(h.atoms);
    // No line of the drawing ends at the bond's middle.
    const ends = [...svg.matchAll(/x2="([-\d.]+)" y2="([-\d.]+)"/g)].map((x) => ({ x: +x[1], y: +x[2] }));
    expect(ends.every((p) => Math.hypot(p.x - mid.x * k, p.y - mid.y * k) > STYLES[0].lineWidth)).toBe(true);
  });

  it('draws the arrowhead of a hashed dative wedge open', () => {
    const m = new Molecule();
    const n = m.addAtom('N', 1, 0);
    const co = m.addAtom('Co', 0, 0);
    m.addBond(n.id, co.id, 1, { kind: 'dative', stereo: 'hash' });
    const svg = renderBody(m, { style: STYLES[0], colors: 'mono', dativeArrows: true });
    expect(svg).toMatch(/<path d="M[^"]*Z" fill="none" stroke=/);
  });
});

describe('library structures', () => {
  it('lays out Wilkinson’s catalyst without overlapping phenyl rings', async () => {
    const m = (await smilesToMolecule('Cl[Rh](<-P(c1ccccc1)(c1ccccc1)c1ccccc1)(<-P(c1ccccc1)(c1ccccc1)c1ccccc1)<-P(c1ccccc1)(c1ccccc1)c1ccccc1'))!;
    const atoms = [...m.atoms.values()];
    const near = (a: number, b: number) => m.bondBetween(a, b) || m.neighbors(a).some((n) => m.bondBetween(n.id, b));
    for (let i = 0; i < atoms.length; i++)
      for (let j = i + 1; j < atoms.length; j++) {
        if (near(atoms[i].id, atoms[j].id)) continue;
        expect(Math.hypot(atoms[i].x - atoms[j].x, atoms[i].y - atoms[j].y)).toBeGreaterThan(0.6);
      }
  });

  it('keeps Wilkinson’s catalyst free of overlaps after Clean', async () => {
    const { cleanStructure } = await import('../src/chem/rdkit');
    const m = (await smilesToMolecule('Cl[Rh](<-P(c1ccccc1)(c1ccccc1)c1ccccc1)(<-P(c1ccccc1)(c1ccccc1)c1ccccc1)<-P(c1ccccc1)(c1ccccc1)c1ccccc1'))!;
    await cleanStructure(m);
    const atoms = [...m.atoms.values()];
    const near = (a: number, b: number) => m.bondBetween(a, b) || m.neighbors(a).some((n) => m.bondBetween(n.id, b));
    let min = Infinity;
    for (let i = 0; i < atoms.length; i++)
      for (let j = i + 1; j < atoms.length; j++) if (!near(atoms[i].id, atoms[j].id)) min = Math.min(min, Math.hypot(atoms[i].x - atoms[j].x, atoms[i].y - atoms[j].y));
    expect(min).toBeGreaterThan(0.6);
  });

  it('keeps the square-planar template square planar after Clean (any metal, also the placeholder M)', async () => {
    const { cleanStructure } = await import('../src/chem/rdkit');
    const { buildGeometry } = await import('../src/templates');
    for (const el of ['M', 'Fe', 'Pt']) {
      const m = buildGeometry('square-planar');
      const metal = [...m.atoms.values()].find((a) => a.el === 'M')!;
      metal.el = el;
      await cleanStructure(m);
      const bonds = [...m.bonds.values()];
      expect(bonds.every((b) => b.stereo === 'none')).toBe(true);
      const angles = bonds.map((b) => {
        const o = m.atom(b.a).id === metal.id ? m.atom(b.b) : m.atom(b.a);
        return Math.round((Math.atan2(o.y - metal.y, o.x - metal.x) * 180) / Math.PI);
      }).sort((p, q) => p - q);
      expect(angles).toEqual([-90, 0, 90, 180]);
    }
  });

  it('still makes a plain tetrahedral drawing tetrahedral (wedges) for a tetrahedral metal', async () => {
    const { cleanStructure } = await import('../src/chem/rdkit');
    const { buildGeometry } = await import('../src/templates');
    const m = buildGeometry('tetrahedral');
    await cleanStructure(m);
    expect([...m.bonds.values()].some((b) => b.stereo !== 'none')).toBe(true);
  });

  it('inserts caffeine upright (ring bonds on the 30° grid)', async () => {
    const m = (await smilesToMolecule('CN1C=NC2=C1C(=O)N(C)C(=O)N2C'))!;
    const six = m.rings().find((r) => r.length === 6)!;
    for (let i = 0; i < 6; i++) {
      const a = m.atom(six[i]);
      const b = m.atom(six[(i + 1) % 6]);
      const deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      expect(Math.abs(deg / 30 - Math.round(deg / 30))).toBeLessThan(0.05);
    }
  });
});

describe('Wilkinson template', () => {
  it('is mirror-symmetric with PPh3 on exact axes and no overlapping atoms', async () => {
    const { arrangeWilkinson, SMILES_EXAMPLES } = await import('../src/examples');
    const m = (await smilesToMolecule(SMILES_EXAMPLES.wilkinson))!;
    arrangeWilkinson(m);
    const rh = metalOf(m, 'Rh');
    const ps = m.neighbors(rh.id).filter((a) => a.el === 'P');
    expect(ps.map((p) => deg(m, rh.id, p)).sort((a, b) => a - b)).toEqual([0, 180, 270]);
    const atoms = [...m.atoms.values()];
    for (const a of atoms) {
      const mirror = atoms.find((b) => b.el === a.el && Math.abs(b.x - rh.x + (a.x - rh.x)) < 1e-6 && Math.abs(b.y - a.y) < 1e-6);
      expect(mirror).toBeDefined();
    }
    const near = (a: number, b: number) => m.bondBetween(a, b) || m.neighbors(a).some((n) => m.bondBetween(n.id, b));
    for (let i = 0; i < atoms.length; i++)
      for (let j = i + 1; j < atoms.length; j++)
        if (!near(atoms[i].id, atoms[j].id)) expect(Math.hypot(atoms[i].x - atoms[j].x, atoms[i].y - atoms[j].y)).toBeGreaterThan(0.6);
  });
});

describe('symmetry of equal ligands', () => {
  it('lays out a complex with equal ligands mirror-symmetrically', async () => {
    // (fac-[CoCl3(NH3)3] has no mirror-symmetric picture in this projection, so it is not listed.)
    for (const smi of ['N->[Co](<-N)(<-N)(<-N)(Cl)Cl', 'Cl[Ti](Cl)(Cl)Cl', 'O=C=[Ni](=C=O)(<-P)<-P', 'Cl[Pd](Cl)(<-P)<-P', 'Cl[Ru](Cl)(<-P)(<-P)(<-P)']) {
      const m = (await smilesToMolecule(smi))!;
      const metal = [...m.atoms.values()].find((a) => ['Co', 'Ti', 'Ni', 'Pd', 'Ru'].includes(a.el))!;
      const ligs = m.bondsOf(metal.id).map((b) => {
        const o = m.atom(b.a === metal.id ? b.b : b.a);
        return { el: o.el, d: deg(m, metal.id, o), st: b.stereo };
      });
      const swap = (st: string) => (st === 'wedge' ? 'hash' : st === 'hash' ? 'wedge' : st);
      const mirrorOk = [0, 45, 90, 135].some((ax) =>
        [false, true].some((sw) =>
          ligs.every((l) => ligs.some((q) => q.el === l.el && q.st === (sw ? swap(l.st) : l.st) && Math.abs((((2 * ax - l.d - q.d) % 360) + 540) % 360 - 180) < 1)),
        ),
      );
      expect(mirrorOk, `${smi}: ${JSON.stringify(ligs)}`).toBe(true);
    }
  });
});
