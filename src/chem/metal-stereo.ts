/**
 * Non-tetrahedral stereo of metal centres written in SMILES (OpenSMILES): square planar
 * @SP1–@SP3 and octahedral @OH1/@OH2 (Leon 2026-12-13). RDKit reads these but its 2D layout
 * does not show them, so the coordination layout is told which ligands are trans (and, for
 * octahedra, the handedness). Other classes (@OH3–30, @TB) are not read: the layout then
 * shows the most symmetric isomer.
 */

/** Stereo of one centre: its SMILES atom index and its neighbours in SMILES order (−1 = an implicit H). */
export interface MetalStereo {
  atom: number;
  kind: 'SP' | 'OH';
  n: number;
  neighbours: number[];
}

const ORGANIC = /^(Cl|Br|B|C|N|O|P|S|F|I|b|c|n|o|p|s)/;

/** Finds the @SP / @OH marks in a SMILES and the neighbour order of their atoms. */
export function parseMetalStereo(smiles: string): MetalStereo[] {
  const s = smiles.trim().split(/\s/)[0];
  const marks = new Map<number, { kind: 'SP' | 'OH'; n: number; hasH: boolean }>();
  const nb = new Map<number, number[]>();
  const add = (a: number, b: number) => nb.set(a, [...(nb.get(a) ?? []), b]);
  const ring = new Map<number, number>();
  const stack: number[] = [];
  let prev = -1;
  let atom = -1;
  let i = 0;
  const bondTo = (cur: number) => {
    if (prev >= 0) {
      add(prev, cur);
      add(cur, prev);
    }
    prev = cur;
  };
  while (i < s.length) {
    const c = s[i];
    if (c === '[') {
      const end = s.indexOf(']', i);
      if (end < 0) return [];
      const body = s.slice(i + 1, end);
      atom++;
      bondTo(atom);
      const m = /@(SP|OH)(\d+)/.exec(body);
      // An H inside the brackets ([RhH]) counts as a neighbour right after the preceding atom.
      const rest = body.replace(/^\d+/, '').replace(/^([A-Z][a-z]?|[a-z]{1,2})/, '').replace(/@(SP|OH|TB)\d+|@@?/g, '');
      const hasH = /^H/.test(rest);
      if (m) marks.set(atom, { kind: m[1] as 'SP' | 'OH', n: Number(m[2]), hasH });
      i = end + 1;
      continue;
    }
    const org = ORGANIC.exec(s.slice(i));
    if (org) {
      atom++;
      bondTo(atom);
      i += org[0].length;
      continue;
    }
    if (c === '(') {
      stack.push(prev);
      i++;
      continue;
    }
    if (c === ')') {
      prev = stack.pop() ?? -1;
      i++;
      continue;
    }
    if (c === '.') {
      prev = -1;
      i++;
      continue;
    }
    if (c === '%' || /[0-9]/.test(c)) {
      const len = c === '%' ? 3 : 1;
      const d = Number(s.slice(c === '%' ? i + 1 : i, i + len));
      const open = ring.get(d);
      if (open === undefined) {
        ring.set(d, prev);
        // The ring bond's place in the neighbour order is where the digit stands.
        add(prev, -1000 - d);
      } else {
        ring.delete(d);
        const list = nb.get(open)!;
        list[list.indexOf(-1000 - d)] = prev;
        add(prev, open);
      }
      i += len;
      continue;
    }
    // Bond symbols (- = # $ : / \ and the dative -> <-) do not change the order.
    i++;
  }
  const out: MetalStereo[] = [];
  for (const [a, m] of marks) {
    const list = [...(nb.get(a) ?? [])];
    if (m.hasH) {
      // The implicit H comes right after the atom the centre is bonded from.
      const fromPrev = list.length && list[0] < a ? 1 : 0;
      list.splice(fromPrev, 0, -1);
    }
    out.push({ atom: a, kind: m.kind, n: m.n, neighbours: list });
  }
  return out;
}

/**
 * The trans pairs (positions in the neighbour list) and, for octahedra, three mutually cis
 * neighbours with the sign of their handedness, or null for an unsupported class.
 */
export function stereoShape(st: MetalStereo): { trans: [number, number][]; chiral?: { three: [number, number, number]; sign: 1 | -1 } } | null {
  if (st.kind === 'SP' && st.neighbours.length === 4) {
    if (st.n === 1) return { trans: [[0, 2], [1, 3]] };
    if (st.n === 2) return { trans: [[0, 1], [2, 3]] };
    if (st.n === 3) return { trans: [[0, 3], [1, 2]] };
  }
  if (st.kind === 'OH' && st.neighbours.length === 6 && (st.n === 1 || st.n === 2)) {
    // Looking from the first neighbour: the next four anticlockwise (@OH1) or clockwise (@OH2), the last trans to the first.
    return { trans: [[0, 5], [1, 3], [2, 4]], chiral: { three: [0, 1, 2], sign: st.n === 1 ? 1 : -1 } };
  }
  return null;
}
