/**
 * 3D coordinates from the 2D drawing, as the starting geometry for quantum-chemical programs
 * (Gaussian, ORCA). Everything runs in this browser.
 *
 * - Organic molecules: OpenChemLib (BSD-3-Clause) builds conformers from its torsion library
 *   (Crystallography Open Database statistics), keeping R/S and E/Z as drawn; each is relaxed
 *   with MMFF94s and the lowest one is kept.
 * - Metal complexes, η ligands, dative bonds and elements without MMFF94 parameters: the drawing
 *   is lifted into 3D (wedges and hashes give depth, η ligands are turned to face their metal)
 *   and relaxed with UFF (see uff.ts); the polyhedron at each metal follows the drawing.
 */
import { expandAbbreviations } from './rdkit';
import { toMolfileV3000 } from '../io/molfile';
import { implicitHydrogens } from '../model/chemistry';
import { element, isMetal, isPlaceholder, shownSymbol } from '../model/elements';
import type { Molecule } from '../model/molecule';
import { metalType, UFF, type FFAtom, type FFBond, type FFHaptic } from './uff';

export interface Atom3D {
  el: string;
  x: number;
  y: number;
  z: number;
  /** Mass number of a labelled isotope. */
  isotope?: number;
  /** Formal charge (for the 3D Molfile). */
  charge?: number;
}

export interface Geometry3D {
  atoms: Atom3D[];
  /** Bonds as drawn (Kekulé orders; 0 = η attachment, shown in the 3D view only). */
  bonds: { a: number; b: number; order: number; aromatic?: boolean }[];
  method: 'MMFF94s' | 'UFF';
  /** Force-field energy (kcal/mol) of the kept conformer; only comparable within one method. */
  energy: number;
  /** Conformers or start geometries tried. */
  tried: number;
  /** Polyhedra chosen at the metals, e.g. "Pt: square planar". */
  centres: string[];
  notes: string[];
}

export interface Options {
  /** Conformers (MMFF94s) or start geometries (UFF) to try; the lowest energy is kept. */
  conformers: number;
  seed: number;
}

export const DEFAULT_OPTIONS: Options = { conformers: 10, seed: 1 };

const ANGSTROM_PER_BOND = 1.5;

/** Seeded random numbers (mulberry32), so a structure gives the same geometry every time. */
function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------- charge and multiplicity

export interface ChargeSpin {
  charge: number;
  multiplicity: number;
  electrons: number;
  notes: string[];
}

/** "2+", "3−", "+", "-" → charge; null when the text is not a charge. */
export function parseChargeText(s: string | undefined): number | null {
  if (!s) return null;
  const m = /^\s*(\d*)\s*([+−-])\s*$/.exec(s) ?? /^\s*([+−-])\s*(\d*)\s*$/.exec(s);
  if (!m) return null;
  const [num, sign] = /\d/.test(m[1]) || m[1] === '' ? [m[1], m[2]] : [m[2], m[1]];
  const n = num ? Number(num) : 1;
  return sign === '+' ? n : -n;
}

/**
 * Total charge and spin multiplicity as drawn: the sum of the atom charges (or the charge at a
 * square bracket around the structure when the atoms carry none), radical dots for unpaired
 * electrons, and the parity of the electron count. Transition metals may have other spin states
 * than the lowest; the result says so.
 */
export function chargeAndSpin(mol: Molecule): ChargeSpin {
  const notes: string[] = [];
  let charge = 0;
  let electrons = 0;
  let unpaired = 0;
  let tm = false;
  for (const a of mol.atoms.values()) {
    const info = element(a.el);
    if (!info) continue;
    charge += a.charge;
    electrons += info.number + implicitHydrogens(mol, a);
    unpaired += a.radical ?? 0;
    if (isMetal(a.el) && ((info.number >= 21 && info.number <= 30) || (info.number >= 39 && info.number <= 48) || (info.number >= 57 && info.number <= 80))) tm = true;
  }
  if (!charge) {
    let bracket = 0;
    for (const b of mol.brackets.values()) bracket += parseChargeText(b.sup) ?? 0;
    if (bracket) {
      charge = bracket;
      notes.push(`Charge ${bracket > 0 ? '+' : ''}${bracket} taken from the bracket.`);
    }
  }
  electrons -= charge;
  let multiplicity = unpaired + 1;
  if ((electrons - unpaired) % 2 !== 0) {
    multiplicity = electrons % 2 ? 2 : 1;
    notes.push(`${electrons} electrons do not fit ${unpaired} drawn unpaired electron${unpaired === 1 ? '' : 's'}: multiplicity set to ${multiplicity}.`);
  }
  if (tm) notes.push('Transition metal: the multiplicity is the lowest one possible; check the spin state.');
  return { charge, multiplicity, electrons, notes };
}

// ------------------------------------------------------------------- preparing the structure

/** The structure with group labels written out, or an error message. */
export async function prepare(mol: Molecule): Promise<Molecule | string> {
  if (!mol.atoms.size) return 'Draw or select a structure first.';
  const pseudo = [...new Set([...mol.atoms.values()].filter((a) => !a.abbr && isPlaceholder(a.el)).map((a) => shownSymbol(a.el)))];
  if (pseudo.length) return `No 3D structure: the drawing has placeholders or text labels (${pseudo.slice(0, 4).join(', ')}). Give them real elements first.`;
  const full = (await expandAbbreviations(mol)).clone();
  // Hydrogen bonds and partial bonds are not part of the structure.
  for (const b of [...full.bonds.values()]) if (b.kind === 'dashed' || b.kind === 'dotted') full.removeBond(b.id);
  return full;
}

function needsUFF(mol: Molecule): string | null {
  const metal = [...mol.atoms.values()].find((a) => isMetal(a.el));
  if (metal) return `${metal.el} has no MMFF94 parameters`;
  if (mol.haptics.size) return 'η ligands';
  if ([...mol.bonds.values()].some((b) => b.kind === 'dative')) return 'dative bonds';
  return null;
}

/** 3D coordinates for the drawing (or a part of it, already cut out). */
export async function generate3D(mol: Molecule, opts: Options = DEFAULT_OPTIONS): Promise<Geometry3D | string> {
  const full = await prepare(mol);
  if (typeof full === 'string') return full;
  const reason = needsUFF(full);
  if (!reason) {
    const r = await mmffGeometry(full, opts);
    if (typeof r !== 'string') return r;
    const g = uffGeometry(full, opts);
    g.notes.unshift(`UFF used: ${r}.`);
    return g;
  }
  const g = uffGeometry(full, opts);
  g.notes.unshift(`UFF used (${reason}). Good enough as a start for a DFT optimisation, not as a result.`);
  return g;
}

// ------------------------------------------------------------------- OpenChemLib + MMFF94s

type OCLModule = typeof import('openchemlib');
let oclPromise: Promise<OCLModule> | null = null;

/** OpenChemLib with the torsion and MMFF94 tables, loaded on first use from the app itself. */
export function loadOCL(): Promise<OCLModule> {
  oclPromise ??= (async () => {
    const ocl = await import('openchemlib');
    const { default: res } = (await import('@ocl-resources')) as { default: Record<string, string> };
    const keep: Record<string, string> = {};
    for (const [k, v] of Object.entries(res)) if (k.startsWith('/resources/cod/') || k.startsWith('/resources/forcefield/')) keep[k] = v;
    ocl.Resources.register(keep);
    return ocl;
  })();
  return oclPromise;
}

async function mmffGeometry(mol: Molecule, opts: Options): Promise<Geometry3D | string> {
  const OCL = await loadOCL();
  let expectedH = 0;
  let heavy = 0;
  for (const a of mol.atoms.values()) {
    if (a.el === 'H') expectedH++;
    else heavy++;
    expectedH += implicitHydrogens(mol, a);
  }
  const base = OCL.Molecule.fromMolfile(toMolfileV3000(mol));
  const gen = new OCL.ConformerGenerator(opts.seed);
  if (!gen.initializeConformers(base, { strategy: OCL.ConformerGenerator.STRATEGY_LIKELY_RANDOM })) return 'OpenChemLib could not read the structure';
  let best: { energy: number; mol: InstanceType<OCLModule['Molecule']> } | null = null;
  let tried = 0;
  for (let i = 0; i < Math.max(1, opts.conformers); i++) {
    const c = gen.getNextConformerAsMolecule();
    if (!c) break;
    tried++;
    let ff: InstanceType<OCLModule['ForceFieldMMFF94']>;
    try {
      ff = new OCL.ForceFieldMMFF94(c, OCL.ForceFieldMMFF94.MMFF94S);
    } catch (e) {
      const m = /atom type to atom \d+ \((\w+)\)/.exec(String(e));
      return m ? `MMFF94 has no parameters for ${m[1]} here` : 'MMFF94 has no parameters for this structure';
    }
    ff.minimise({ maxIts: 4000 });
    const energy = ff.getTotalEnergy();
    if (!best || energy < best.energy) best = { energy, mol: c };
  }
  if (!best) return 'no conformer could be built';
  const m = best.mol;
  const n = m.getAllAtoms();
  let hFound = 0;
  for (let i = 0; i < n; i++) if (m.getAtomicNo(i) === 1) hFound++;
  if (n - hFound !== heavy || hFound !== expectedH) return `OpenChemLib counts ${hFound} H instead of ${expectedH}`;
  const atoms: Atom3D[] = [];
  for (let i = 0; i < n; i++) {
    const el = m.getAtomLabel(i);
    const mass = m.getAtomMass(i);
    const charge = m.getAtomCharge(i);
    atoms.push({ el, x: m.getAtomX(i), y: m.getAtomY(i), z: m.getAtomZ(i), ...(mass ? { isotope: mass } : {}), ...(charge ? { charge } : {}) });
  }
  const bonds: Geometry3D['bonds'] = [];
  for (let b = 0; b < m.getAllBonds(); b++) bonds.push({ a: m.getBondAtom(0, b), b: m.getBondAtom(1, b), order: m.getBondOrder(b), ...(m.isAromaticBond(b) ? { aromatic: true } : {}) });
  centre(atoms);
  return { atoms, bonds, method: 'MMFF94s', energy: best.energy, tried, centres: [], notes: [] };
}

function centre(atoms: Atom3D[]): void {
  if (!atoms.length) return;
  const c = atoms.reduce((s, a) => [s[0] + a.x, s[1] + a.y, s[2] + a.z], [0, 0, 0]).map((v) => v / atoms.length);
  for (const a of atoms) {
    a.x -= c[0];
    a.y -= c[1];
    a.z -= c[2];
  }
}

// ------------------------------------------------------------------- UFF

type V = [number, number, number];
const vsub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vadd = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vmul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const vdot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vcross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vlen = (a: V) => Math.hypot(a[0], a[1], a[2]);
const vnorm = (a: V): V => {
  const l = vlen(a);
  return l < 1e-9 ? [0, 0, 0] : vmul(a, 1 / l);
};

/** Rotation of v about the unit axis k by angle t (Rodrigues). */
function rotate(v: V, k: V, t: number): V {
  const c = Math.cos(t);
  const s = Math.sin(t);
  return vadd(vadd(vmul(v, c), vmul(vcross(k, v), s)), vmul(k, vdot(k, v) * (1 - c)));
}

/** Small rings (up to 8 atoms) through each bond: the shortest cycle containing it. */
function smallRings(n: number, adj: number[][]): number[][] {
  const rings: number[][] = [];
  const seen = new Set<string>();
  for (let a = 0; a < n; a++)
    for (const b of adj[a]) {
      if (b < a) continue;
      // Shortest path from a to b without the bond a-b.
      const prev = new Map<number, number>([[a, -1]]);
      const queue = [a];
      while (queue.length && !prev.has(b)) {
        const cur = queue.shift()!;
        for (const nx of adj[cur]) {
          if ((cur === a && nx === b) || prev.has(nx)) continue;
          prev.set(nx, cur);
          queue.push(nx);
        }
      }
      if (!prev.has(b)) continue;
      const path: number[] = [];
      for (let x = b; x !== -1; x = prev.get(x)!) path.push(x);
      if (path.length > 8) continue;
      const key = [...path].sort((p, q) => p - q).join();
      if (!seen.has(key)) {
        seen.add(key);
        rings.push(path);
      }
    }
  return rings;
}

interface Built {
  atoms: FFAtom[];
  isotopes: (number | undefined)[];
  charges: number[];
  bonds: FFBond[];
  /** Drawn bond orders (FFBond.order is 1.5 in aromatic rings). */
  drawnOrder: number[];
  haptics: FFHaptic[];
  /** Lifted start coordinates. */
  x: Float64Array;
  /** Stereocentres: centre and its first three neighbours, with the handedness drawn. */
  chiral: { c: number; n: [number, number, number]; sign: number }[];
  depth: Set<number>;
}

interface TypeContext {
  adj: number[][];
  /** Hydrogens not in adj (implicit ones of the drawing). */
  hCount: number[];
  doubles: number[];
  triples: number[];
  /** Sum of the drawn bond orders to the atoms in adj. */
  valence: number[];
  aromatic: Set<number>;
  inHaptic: Set<number>;
  isSp2: (i: number) => boolean;
  isMetalAt: (i: number) => boolean;
}

/** UFF atom type of atom i from its element, neighbours and bond orders. */
function uffType(el: string, i: number, c: TypeContext): FFAtom {
  const coord = c.adj[i].length + c.hCount[i];
  let type: string;
  if (isMetal(el)) return { el, type: metalType(el), metal: true };
  switch (el) {
    case 'H':
      type = 'H_';
      break;
    case 'C':
      type = c.triples[i] || c.doubles[i] >= 2 ? 'C_1' : c.aromatic.has(i) || c.inHaptic.has(i) ? 'C_R' : c.doubles[i] || coord === 3 ? 'C_2' : 'C_3';
      break;
    case 'N':
      if (c.triples[i] || (c.doubles[i] && coord === 1 && c.doubles[i] >= 2)) type = 'N_1';
      else if (c.aromatic.has(i)) type = 'N_R';
      else if (c.doubles[i]) type = 'N_2';
      else if (coord <= 3 && c.adj[i].some((j) => c.isSp2(j) && !c.isMetalAt(j))) type = 'N_R';
      else type = 'N_3';
      break;
    case 'O':
      type = c.doubles[i] ? 'O_2' : c.aromatic.has(i) ? 'O_R' : 'O_3';
      break;
    case 'S':
      type = c.aromatic.has(i) ? 'S_R' : c.valence[i] >= 6 ? 'S_3+6' : c.valence[i] >= 4 ? 'S_3+4' : c.doubles[i] && c.adj[i].length === 1 ? 'S_2' : 'S_3+2';
      break;
    case 'P':
      type = c.valence[i] + c.hCount[i] >= 5 ? 'P_3+5' : 'P_3+3';
      break;
    case 'B':
      type = coord >= 4 ? 'B_3' : 'B_2';
      break;
    case 'F':
      type = 'F_';
      break;
    case 'I':
      type = 'I_';
      break;
    case 'Cl':
    case 'Br':
      type = el;
      break;
    case 'Si':
    case 'Ge':
      type = `${el}3`;
      break;
    case 'As':
      type = 'As3+3';
      break;
    case 'Se':
    case 'Te':
      type = `${el}3+2`;
      break;
    default:
      type = metalType(el);
  }
  return { el, type, metal: false };
}

/** Atom typing, hydrogens and the start geometry lifted from the drawing. */
function build(mol: Molecule, rand: () => number): Built {
  const ids = [...mol.atoms.keys()];
  const index = new Map(ids.map((id, i) => [id, i]));
  const heavy = ids.map((id) => mol.atoms.get(id)!);
  const n0 = heavy.length;
  const bonds: FFBond[] = [];
  for (const b of mol.bonds.values()) bonds.push({ a: index.get(b.a)!, b: index.get(b.b)!, order: b.kind === 'dative' ? 1 : b.order });
  const haptics: FFHaptic[] = [...mol.haptics.values()].map((h) => ({ metal: index.get(h.metal)!, atoms: h.atoms.map((a) => index.get(a)!) }));
  const inHaptic = new Set(haptics.flatMap((h) => h.atoms));
  const hCount = heavy.map((a) => (a.el === 'H' ? 0 : implicitHydrogens(mol, a)));

  // Start coordinates of the drawn atoms: y up (molfile convention), depth from wedges.
  const pos: V[] = heavy.map((a) => [a.x * ANGSTROM_PER_BOND, -a.y * ANGSTROM_PER_BOND, (a.z ?? 0) * ANGSTROM_PER_BOND]);
  const depth = new Set<number>();
  for (const b of mol.bonds.values()) {
    if (b.stereo !== 'wedge' && b.stereo !== 'hash') continue;
    const i = index.get(b.a)!;
    const j = index.get(b.b)!;
    // About 50° out of the drawing plane, as in a tetrahedral centre drawn with wedges.
    const len = Math.hypot(pos[j][0] - pos[i][0], pos[j][1] - pos[i][1]);
    pos[j][2] += (b.stereo === 'wedge' ? 1.2 : -1.2) * len;
    depth.add(i);
    depth.add(j);
  }
  for (const a of heavy) if (a.z) depth.add(index.get(a.id)!);
  const adj: number[][] = heavy.map(() => []);
  for (const b of bonds) {
    adj[b.a].push(b.b);
    adj[b.b].push(b.a);
  }

  // Aromatic rings (5- and 6-membered, conjugated) for the planar UFF types.
  const doubles = heavy.map(() => 0);
  const triples = heavy.map(() => 0);
  const valence = heavy.map(() => 0);
  for (const b of bonds) {
    valence[b.a] += b.order;
    valence[b.b] += b.order;
    if (b.order === 2) (doubles[b.a]++, doubles[b.b]++);
    if (b.order === 3) (triples[b.a]++, triples[b.b]++);
  }
  const aromatic = new Set<number>();
  const aromaticBond = new Set<string>();
  for (const ring of smallRings(n0, adj)) {
    if (ring.length !== 5 && ring.length !== 6) continue;
    const ok = ring.every((i) => doubles[i] > 0 || (['N', 'O', 'S'].includes(heavy[i].el) && adj[i].length + hCount[i] <= 3) || inHaptic.has(i));
    const dbl = ring.filter((i, k) => {
      const j = ring[(k + 1) % ring.length];
      return bonds.some((b) => b.order === 2 && ((b.a === i && b.b === j) || (b.a === j && b.b === i)));
    }).length;
    if (ok && (dbl >= 2 || ring.every((i) => inHaptic.has(i)))) {
      for (let k = 0; k < ring.length; k++) {
        aromatic.add(ring[k]);
        const [p, q] = [ring[k], ring[(k + 1) % ring.length]];
        aromaticBond.add(`${Math.min(p, q)},${Math.max(p, q)}`);
      }
    }
  }
  const drawnOrder = bonds.map((b) => b.order);
  for (const b of bonds) if (aromaticBond.has(`${Math.min(b.a, b.b)},${Math.max(b.a, b.b)}`)) b.order = 1.5;

  const isSp2 = (i: number) => doubles[i] > 0 || aromatic.has(i) || inHaptic.has(i);
  const types: FFAtom[] = heavy.map((a, i) => uffType(a.el, i, { adj, hCount, doubles, triples, valence, aromatic, inHaptic, isSp2, isMetalAt: (j) => isMetal(heavy[j].el) }));

  // η ligands face their metal: turn each ring (with what hangs on it) so that its plane is
  // perpendicular to the metal direction, at the usual distance.
  for (const h of haptics) {
    if (h.atoms.length < 3) continue;
    const m = pos[h.metal];
    const ligand = new Set<number>(h.atoms);
    const stack = [...h.atoms];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const nx of adj[cur]) if (!ligand.has(nx) && !types[nx].metal) (ligand.add(nx), stack.push(nx));
    }
    const c = vmul(h.atoms.reduce((s, i) => vadd(s, pos[i]), [0, 0, 0] as V), 1 / h.atoms.length);
    let normal: V = [0, 0, 0];
    for (let k = 0; k < h.atoms.length; k++) normal = vadd(normal, vcross(vsub(pos[h.atoms[k]], c), vsub(pos[h.atoms[(k + 1) % h.atoms.length]], c)));
    normal = vnorm(normal);
    if (!vlen(normal)) normal = [0, 0, 1];
    let d = vnorm(vsub(c, m));
    if (!vlen(d)) d = [0, 0, 1];
    if (vdot(normal, d) < 0) normal = vmul(normal, -1);
    const axis = vnorm(vcross(normal, d));
    const angle = Math.acos(Math.max(-1, Math.min(1, vdot(normal, d))));
    const target = vadd(m, vmul(d, 1.7));
    for (const i of ligand) {
      const rel = vsub(pos[i], c);
      pos[i] = vadd(target, vlen(axis) ? rotate(rel, axis, angle) : rel);
    }
    depth.add(h.metal);
  }

  // Small random depth so that nothing is stuck in the drawing plane.
  for (const p of pos) p[2] += (rand() - 0.5) * 0.3;

  // Hydrogens: away from the neighbours (and from an η metal).
  const atoms = [...types];
  const isotopes: (number | undefined)[] = heavy.map((a) => a.isotope);
  const charges = heavy.map((a) => a.charge);
  const all: V[] = [...pos];
  const hapticMetal = new Map<number, number>();
  for (const h of haptics) for (const a of h.atoms) hapticMetal.set(a, h.metal);
  for (let i = 0; i < n0; i++) {
    const k = hCount[i];
    if (!k) continue;
    const p = pos[i];
    const around = [...adj[i].map((j) => pos[j]), ...(hapticMetal.has(i) ? [pos[hapticMetal.get(i)!]] : [])];
    let d0: V = vmul(around.reduce((s, q) => vadd(s, vnorm(vsub(q, p))), [0, 0, 0] as V), -1);
    d0 = vlen(d0) > 0.1 ? vnorm(d0) : around.length === 1 ? vnorm(vsub(p, around[0])) : [1, 0, 0];
    if (!vlen(d0)) d0 = [1, 0, 0];
    const z: V = Math.abs(d0[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    let u = vnorm(vsub(z, vmul(d0, vdot(z, d0))));
    if (types[i].type.endsWith('_2') || types[i].type.endsWith('_R')) u = vnorm(vcross(d0, u));
    const v = vcross(d0, u);
    const alpha = k === 1 ? 0 : k === 2 && around.length >= 2 ? 54.75 : k === 2 && isSp2(i) ? 60 : k === 2 ? 54.75 : 70.5;
    const len = 1.09;
    for (let h = 0; h < k; h++) {
      const phi = (2 * Math.PI * h) / k;
      const dir = vadd(vmul(d0, Math.cos((alpha * Math.PI) / 180)), vmul(vadd(vmul(u, Math.cos(phi)), vmul(v, Math.sin(phi))), Math.sin((alpha * Math.PI) / 180)));
      const hi = atoms.length;
      atoms.push({ el: 'H', type: 'H_', metal: false });
      isotopes.push(undefined);
      charges.push(0);
      drawnOrder.push(1);
      all.push(vadd(p, vmul(dir, len)));
      bonds.push({ a: i, b: hi, order: 1 });
      adj[i].push(hi);
    }
  }
  const x = new Float64Array(all.length * 3);
  all.forEach((q, i) => x.set(q, 3 * i));

  // Stereocentres drawn with wedges: remember their handedness.
  const chiral: Built['chiral'] = [];
  for (const c of depth) {
    if (c >= n0 || types[c].metal || adj[c].length < 3) continue;
    const nb = adj[c].slice(0, 3) as [number, number, number];
    chiral.push({ c, n: nb, sign: Math.sign(signedVolume(x, c, nb)) });
  }
  return { atoms, isotopes, charges, bonds, drawnOrder, haptics, x, chiral, depth };
}

function signedVolume(x: Float64Array, c: number, [a, b, d]: [number, number, number]): number {
  const p = (i: number): V => [x[3 * i] - x[3 * c], x[3 * i + 1] - x[3 * c + 1], x[3 * i + 2] - x[3 * c + 2]];
  return vdot(p(a), vcross(p(b), p(d)));
}

function uffGeometry(mol: Molecule, opts: Options): Geometry3D {
  const tries = Math.max(1, Math.min(opts.conformers, 5));
  let best: { x: Float64Array; e: number; b: Built; ff: UFF; chiralOk: boolean } | null = null;
  for (let t = 0; t < tries; t++) {
    const b = build(mol, rng(opts.seed * 7919 + t));
    const ff = new UFF(b.atoms, b.bonds, b.haptics, b.x, (m) => b.depth.has(m));
    const x = Float64Array.from(b.x);
    const r = ff.minimise(x, 3000);
    const chiralOk = b.chiral.every((s) => !s.sign || Math.sign(signedVolume(x, s.c, s.n)) === s.sign);
    if (!best || (chiralOk && !best.chiralOk) || (chiralOk === best.chiralOk && r.energy < best.e)) best = { x, e: r.energy, b, ff, chiralOk };
  }
  const { x, b, ff } = best!;
  const atoms: Atom3D[] = b.atoms.map((a, i) => ({
    el: a.el,
    x: x[3 * i],
    y: x[3 * i + 1],
    z: x[3 * i + 2],
    ...(b.isotopes[i] ? { isotope: b.isotopes[i] } : {}),
    ...(b.charges[i] ? { charge: b.charges[i] } : {}),
  }));
  centre(atoms);
  const bonds: Geometry3D['bonds'] = b.bonds.map((q, i) => ({ a: q.a, b: q.b, order: b.drawnOrder[i], ...(q.order === 1.5 ? { aromatic: true } : {}) }));
  for (const h of b.haptics) for (const a of h.atoms) bonds.push({ a: h.metal, b: a, order: 0 });
  const notes: string[] = [];
  if (!best!.chiralOk) notes.push('A stereocentre came out inverted: check R/S in the 3D view.');
  return {
    atoms,
    bonds,
    method: 'UFF',
    energy: best!.e,
    tried: tries,
    centres: ff.centres.map((c) => `${b.atoms[c.metal].el}: ${c.shape}`),
    notes,
  };
}

/** The UFF force field and start geometry of a prepared structure (for tests). */
export function uffSetup(mol: Molecule, seed = 1): { ff: UFF; x: Float64Array } {
  const b = build(mol, rng(seed));
  return { ff: new UFF(b.atoms, b.bonds, b.haptics, b.x, (m) => b.depth.has(m)), x: Float64Array.from(b.x) };
}

// ------------------------------------------------------------------- relaxing an edited geometry

/** UFF set up on a 3D geometry itself (atoms moved by hand), typed from its bonds. */
function uffForGeometry(g: Geometry3D): { ff: UFF; x: Float64Array } {
  const n = g.atoms.length;
  const isH = g.atoms.map((a) => a.el === 'H');
  const adj: number[][] = g.atoms.map(() => []);
  const hCount = g.atoms.map(() => 0);
  const doubles = g.atoms.map(() => 0);
  const triples = g.atoms.map(() => 0);
  const valence = g.atoms.map(() => 0);
  const aromatic = new Set<number>();
  const bonds: FFBond[] = [];
  const hapticPairs: [number, number][] = [];
  for (const b of g.bonds) {
    if (b.order === 0) {
      const [m, a] = isMetal(g.atoms[b.a].el) ? [b.a, b.b] : [b.b, b.a];
      hapticPairs.push([m, a]);
      continue;
    }
    bonds.push({ a: b.a, b: b.b, order: b.aromatic ? 1.5 : b.order });
    if (b.aromatic) (aromatic.add(b.a), aromatic.add(b.b));
    for (const [p, q] of [
      [b.a, b.b],
      [b.b, b.a],
    ]) {
      if (isH[q] && !isH[p]) hCount[p]++;
      else adj[p].push(q);
      if (!isH[q]) valence[p] += b.order;
      if (b.order === 2) doubles[p]++;
      if (b.order === 3) triples[p]++;
    }
  }
  // η ligands: the atoms bound to one metal by η bonds, split into connected pieces.
  const haptics: FFHaptic[] = [];
  for (const m of new Set(hapticPairs.map(([x]) => x))) {
    const left = new Set(hapticPairs.filter(([x]) => x === m).map(([, a]) => a));
    while (left.size) {
      const first = left.values().next().value as number;
      const piece = [first];
      left.delete(first);
      for (let k = 0; k < piece.length; k++)
        for (const nb of adj[piece[k]])
          if (left.has(nb)) {
            left.delete(nb);
            piece.push(nb);
          }
      haptics.push({ metal: m, atoms: piece });
    }
  }
  const inHaptic = new Set(haptics.flatMap((h) => h.atoms));
  const isSp2 = (i: number) => doubles[i] > 0 || aromatic.has(i) || inHaptic.has(i);
  const ctx = { adj, hCount, doubles, triples, valence, aromatic, inHaptic, isSp2, isMetalAt: (j: number) => isMetal(g.atoms[j].el) };
  const atoms = g.atoms.map((a, i) => uffType(a.el, i, ctx));
  const x = new Float64Array(n * 3);
  g.atoms.forEach((a, i) => x.set([a.x, a.y, a.z], 3 * i));
  // The polyhedron at each metal follows the present 3D geometry.
  return { ff: new UFF(atoms, bonds, haptics, x, () => true), x };
}

export interface RelaxResult {
  geometry: Geometry3D;
  /** The force field that relaxed the structure. */
  method: 'MMFF94s' | 'UFF';
}

/**
 * Relaxes a geometry after atoms were moved by hand. The atoms in `held` keep their place
 * (UFF: OpenChemLib's MMFF94s cannot hold atoms); with none held, a MMFF94s geometry is relaxed
 * with MMFF94s again. Atom order, bonds and the other fields stay as they are.
 */
export async function relaxGeometry(g: Geometry3D, held: Iterable<number> = []): Promise<RelaxResult> {
  const fixed = [...new Set(held)].filter((i) => i >= 0 && i < g.atoms.length);
  if (!fixed.length && g.method === 'MMFF94s') {
    const r = await relaxMMFF(g);
    if (r) return { geometry: r, method: 'MMFF94s' };
  }
  const { ff, x } = uffForGeometry(g);
  const r = ff.minimise(x, 3000, 0.05, fixed);
  const atoms = g.atoms.map((a, i) => ({ ...a, x: x[3 * i], y: x[3 * i + 1], z: x[3 * i + 2] }));
  // Without held atoms the structure may drift; with them it stays where the user put it.
  if (!fixed.length) centre(atoms);
  return { geometry: { ...g, atoms, method: 'UFF', energy: r.energy, centres: ff.centres.map((c) => `${g.atoms[c.metal].el}: ${c.shape}`) }, method: 'UFF' };
}

async function relaxMMFF(g: Geometry3D): Promise<Geometry3D | null> {
  const OCL = await loadOCL();
  const f = (v: number) => v.toFixed(4).padStart(10);
  const n3 = (v: number) => String(v).padStart(3);
  const bonds = g.bonds.filter((b) => b.order > 0);
  const lines = ['', '  CSZ       3D', '', `${n3(g.atoms.length)}${n3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`];
  for (const a of g.atoms) lines.push(`${f(a.x)}${f(a.y)}${f(a.z)} ${a.el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`);
  for (const b of bonds) lines.push(`${n3(b.a + 1)}${n3(b.b + 1)}${n3(b.order)}  0`);
  for (const [i, a] of g.atoms.entries()) if (a.charge) lines.push(`M  CHG  1 ${n3(i + 1)} ${n3(a.charge)}`);
  lines.push('M  END', '');
  try {
    const m = OCL.Molecule.fromMolfile(lines.join('\n'));
    if (m.getAllAtoms() !== g.atoms.length) return null;
    const ff = new OCL.ForceFieldMMFF94(m, OCL.ForceFieldMMFF94.MMFF94S);
    // Only a finished minimisation writes its coordinates back.
    if (ff.minimise({ maxIts: 20000 }) !== 0) return null;
    const atoms = g.atoms.map((a, i) => ({ ...a, x: m.getAtomX(i), y: m.getAtomY(i), z: m.getAtomZ(i) }));
    if (atoms.some((a, i) => a.el !== m.getAtomLabel(i) || !Number.isFinite(a.x))) return null;
    centre(atoms);
    return { ...g, atoms, method: 'MMFF94s', energy: ff.getTotalEnergy() };
  } catch {
    return null;
  }
}
