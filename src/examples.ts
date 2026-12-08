import { addRing } from './editor/sketch';
import { Molecule } from './model/molecule';
import { setPerspective } from './model/perspective';

/** Example structures. Haptic complexes are built directly because SMILES cannot express η bonds. */
export const SMILES_EXAMPLES: Record<string, string> = {
  cisplatin: 'N->[Pt](Cl)(Cl)<-N',
  hexaamminecobalt: 'N->[Co+3](<-N)(<-N)(<-N)(<-N)<-N',
  wilkinson: 'Cl[Rh](<-P(c1ccccc1)(c1ccccc1)c1ccccc1)(<-P(c1ccccc1)(c1ccccc1)c1ccccc1)<-P(c1ccccc1)(c1ccccc1)c1ccccc1',
  alanine: 'C[C@@H](C(=O)O)N',
  benzene: 'C1=CC=CC=C1',
  aspirin: 'CC(=O)OC1=CC=CC=C1C(=O)O',
  caffeine: 'CN1C=NC2=C1C(=O)N(C)C(=O)N2C',
  glucose: 'OC[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@@H]1O',
};

/** Ferrocene with both Cp rings in perspective (eclipsed, front edges bold), as in textbooks. */
export function ferrocene(): Molecule {
  const m = new Molecule();
  const fe = m.addAtom('Fe', 0, 0);
  for (const y of [-1.45, 1.45]) {
    const ring = addRing(m, 5, { center: { x: 0, y } });
    setPerspective(m, m.addHaptic(fe.id, ring.map((a) => a.id)), true);
  }
  return m;
}

export function zeise(): Molecule {
  const m = new Molecule();
  const pt = m.addAtom('Pt', 0, 0, { charge: -1 });
  for (const [x, y] of [[-1.3, 0], [0, -1.3], [0, 1.3]]) m.addBond(pt.id, m.addAtom('Cl', x, y).id);
  const a = m.addAtom('C', 1.5, -0.5);
  const b = m.addAtom('C', 1.5, 0.5);
  m.addBond(a.id, b.id, 2);
  m.addHaptic(pt.id, [a.id, b.id]);
  return m;
}

/**
 * Wilkinson's catalyst as in textbooks (Leon 2026-12-08), mirror-symmetric: Rh in the middle,
 * Cl below, PPh3 above, left and right on exact axes, the phenyl rings fanned out so that none
 * overlap. Ring directions (degrees from the Rh–P direction) found by maximising the smallest
 * gap between rings (edges, not only atoms) with Rh–P = 2.6 bond lengths.
 */
export function arrangeWilkinson(m: Molecule): void {
  const rh = [...m.atoms.values()].find((a) => a.el === 'Rh');
  if (!rh) return;
  const L = 2.6;
  const fan: Record<'top' | 'left' | 'right', number[]> = { top: [-80, 0, 80], left: [-120, -40, 40], right: [-40, 40, 120] };
  const deg = Math.PI / 180;
  for (const p of m.neighbors(rh.id)) {
    if (p.el !== 'P') continue;
    const dx = p.x - rh.x;
    const dy = p.y - rh.y;
    const side = Math.abs(dy) >= Math.abs(dx) ? (dy < 0 ? 'top' : null) : dx < 0 ? 'left' : 'right';
    if (!side) continue;
    const out = side === 'top' ? -90 : side === 'left' ? 180 : 0;
    p.x = rh.x + Math.cos(out * deg) * L;
    p.y = rh.y + Math.sin(out * deg) * L;
    const ipsos = m.neighbors(p.id).filter((n) => n.id !== rh.id);
    if (ipsos.length !== 3) continue;
    // Keep the rings' order around P (no crossings): sorted by their current direction.
    const rel = (a: { x: number; y: number }) => {
      const t = Math.atan2(a.y - p.y, a.x - p.x) / deg - out;
      return ((t + 540) % 360) - 180;
    };
    ipsos.sort((a, b) => rel(a) - rel(b));
    ipsos.forEach((ipso, i) => {
      const ang = (out + fan[side][i]) * deg;
      const d = { x: Math.cos(ang), y: Math.sin(ang) };
      const c = { x: p.x + 2 * d.x, y: p.y + 2 * d.y };
      // Walk the ring from the ipso atom and put it on a regular hexagon.
      const walk = [ipso.id];
      let prev = p.id;
      let cur = ipso.id;
      for (let k = 0; k < 5; k++) {
        const next = m.neighbors(cur).find((n) => n.id !== prev && !walk.includes(n.id) && n.id !== p.id);
        if (!next) return;
        walk.push(next.id);
        [prev, cur] = [cur, next.id];
      }
      walk.forEach((id, k) => {
        const a = ang + Math.PI + (k * Math.PI) / 3;
        Object.assign(m.atom(id), { x: c.x + Math.cos(a), y: c.y + Math.sin(a) });
      });
    });
  }
  const cl = m.neighbors(rh.id).find((a) => a.el === 'Cl');
  if (cl) Object.assign(cl, { x: rh.x, y: rh.y + 1.6 });
}
