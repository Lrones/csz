import type { BondStereo, Molecule, Point } from './molecule';
import { isMetal } from './elements';
import { GEOMETRIES } from '../templates';

/**
 * Layout of coordination centres in structures from SMILES, following the coordination
 * templates (templates.ts): the ligands are put onto the template directions (exactly
 * horizontal / vertical / on the 30° grid), with wedges and hashes where the template has
 * them (tetrahedral, trigonal bipyramidal, octahedral), and the template's metal–ligand bond
 * length. Chelate rings keep both donor atoms on neighbouring template positions; the rest of
 * the ring is relaxed around them. η2 / η3 ligands count as one position and are set across
 * it (an η2 double bond perpendicular to the η line).
 */

/** Drawn length of a metal–ligand bond to a labelled atom (= template ligand distance). */
export const ML_LABELLED = 1.6;
/** Drawn length of a metal–ligand bond to a bare skeletal carbon (no label at that end). */
export const ML_CARBON = 1.15;

interface Site {
  deg: number;
  stereo: BondStereo;
  /** A back site where a chelate ring may sit, drawn with hashed bonds to the metal. */
  ring?: boolean;
}

interface Variant {
  sites: Site[];
  /** Extra cost: flat fallbacks are only used when chelates cannot fit the 3D template. */
  penalty?: number;
  /** Rotations (degrees) the variant may be used in, and whether it may be mirrored. */
  rotations: number[];
  mirror: boolean;
  /** Variant B of the tetrahedron: the in-plane pair is meant for a chelate (ring). */
  forChelate?: boolean;
}

const fromTemplate = (id: string): Site[] => GEOMETRIES.find((g) => g.id === id)!.bonds.map(([deg, stereo]) => ({ deg, stereo }));
/** n directions evenly around, all in the plane (the first one up). */
const flat = (n: number): Site[] => Array.from({ length: n }, (_, i) => ({ deg: -90 + (360 * i) / n, stereo: 'none' as BondStereo }));
const GRID = Array.from({ length: 12 }, (_, i) => i * 30);
const QUARTER = [0, 90, 180, 270];

/** Metals usually drawn square planar with four ligands (d8: Pt(II), Pd(II), Rh(I)...; Cu(II)). Ni is left tetrahedral (Ni(CO)4). */
const SQUARE_PLANAR = new Set(['Pd', 'Pt', 'Rh', 'Ir', 'Au', 'Cu', 'Ag']);

function variants(metal: string, cn: number): Variant[] {
  switch (cn) {
    case 1:
      return [{ sites: [{ deg: 0, stereo: 'none' }], rotations: GRID, mirror: false }];
    case 2:
      return [{ sites: [{ deg: 0, stereo: 'none' }, { deg: 180, stereo: 'none' }], rotations: [0, 30, 60, 90, 120, 150], mirror: false }];
    case 3:
      return [{ sites: fromTemplate('trigonal-planar'), rotations: GRID, mirror: false }];
    case 4:
      if (SQUARE_PLANAR.has(metal)) return [{ sites: fromTemplate('square-planar'), rotations: [0], mirror: false }];
      return [
        { sites: fromTemplate('tetrahedral'), rotations: QUARTER, mirror: true },
        // Two ligands of a ring (Al2Cl6, chelates) in the plane at ±45°, the other two in front
        // and behind on the opposite side.
        { sites: fromTemplate('square-planar'), rotations: [0], mirror: false, penalty: 40 },
        {
          sites: [
            { deg: -45, stereo: 'none' },
            { deg: 45, stereo: 'none' },
            { deg: 135, stereo: 'wedge' },
            { deg: -135, stereo: 'hash' },
          ],
          rotations: QUARTER,
          mirror: true,
          forChelate: true,
        },
      ];
    case 5:
      return [
        { sites: fromTemplate('trigonal-bipyramidal'), rotations: [0, 180], mirror: true },
        { sites: flat(5), rotations: [0, 180], mirror: false, penalty: 40 },
      ];
    case 6:
      return [
        { sites: fromTemplate('octahedral'), rotations: [0, 180], mirror: true },
        // One chelate on the two back sites, its ring in the plane between them and the axial
        // ligand (M(N^N)Cl4 as usually drawn): hashed bonds to the donors.
        {
          sites: [
            { deg: -90, stereo: 'none' },
            { deg: 90, stereo: 'none' },
            { deg: 150, stereo: 'wedge' },
            { deg: 30, stereo: 'wedge' },
            { deg: 225, stereo: 'hash', ring: true },
            { deg: -45, stereo: 'hash', ring: true },
          ],
          rotations: [0, 180],
          mirror: false,
          forChelate: true,
        },
        // Two or three chelates ([Co(en)3]3+): all rings in the plane, 60° apart.
        { sites: flat(6), rotations: [0, 30], mirror: false, penalty: 40 },
      ];
    default:
      return [];
  }
}

/** One coordination position of a metal: a bonded atom or an open η bond (η2-alkene, η3-allyl). */
interface Arm {
  /** Ligand atom bonded to the metal, or the atoms of the η bond. */
  atoms: number[];
  bond?: number;
  haptic?: number;
  /** Atoms that move with the ligand (the ligand fragment, without the metal). */
  tree: Set<number>;
}

const rad = (d: number) => (d * Math.PI) / 180;
const wrap = (t: number) => Math.atan2(Math.sin(t), Math.cos(t));

/** Atoms reachable from `start` without passing through `block` (bonds and η bonds). */
function fragment(mol: Molecule, start: number[], block: number): Set<number> {
  const seen = new Set(start);
  const stack = [...start];
  while (stack.length) {
    const cur = stack.pop()!;
    const next = mol.neighbors(cur).map((a) => a.id);
    for (const h of mol.haptics.values()) {
      if (h.metal === cur) next.push(...h.atoms);
      else if (h.atoms.includes(cur)) next.push(h.metal, ...h.atoms);
    }
    for (const n of next) {
      if (n === block || seen.has(n)) continue;
      seen.add(n);
      stack.push(n);
    }
  }
  return seen;
}

/** Whether a ligand atom is drawn with a label (heteroatom, metal, abbreviation, explicit label). */
function labelled(mol: Molecule, id: number): boolean {
  const a = mol.atom(id);
  return a.el !== 'C' || !!a.abbr || a.showLabel === true || a.charge !== 0 || !!a.isotope || mol.neighbors(id).length <= 1;
}

/** A coordination centre: a metal, or the metal placeholder M. */
export function isCentre(el: string): boolean {
  return isMetal(el) || el === 'M';
}

export function mlLength(mol: Molecule, ligand: number): number {
  return labelled(mol, ligand) ? ML_LABELLED : ML_CARBON;
}

/**
 * A metal in a three-membered ring with two bonded non-metal atoms (C1C[Pt]1, O=C1O[Ni]1) is
 * an η2 complex of a double bond: the two σ bonds become one η2 bond to that bond, and the
 * bond between the two atoms gets one order more when the σ bonds were covalent (valence).
 */
export function metallacyclopropanesToEta2(mol: Molecule): void {
  for (const metal of [...mol.atoms.values()]) {
    if (!isMetal(metal.el)) continue;
    const nb = mol.neighbors(metal.id).filter((a) => !isMetal(a.el));
    for (let i = 0; i < nb.length; i++) {
      for (let j = i + 1; j < nb.length; j++) {
        const ab = mol.bondBetween(nb[i].id, nb[j].id);
        const ma = mol.bondBetween(metal.id, nb[i].id);
        const mb = mol.bondBetween(metal.id, nb[j].id);
        if (!ab || !ma || !mb || ab.kind !== 'covalent' || ab.order === 3) continue;
        if (ma.order !== 1 || mb.order !== 1) continue;
        if (ma.kind === 'covalent' && mb.kind === 'covalent') ab.order = (ab.order + 1) as 2 | 3;
        // C1=C->[Pt]1 (Zeise's salt written with one dative bond): the double bond is there already.
        else if ((ma.kind === 'covalent' || mb.kind === 'covalent') && ab.order === 1) continue;
        mol.removeBond(ma.id);
        mol.removeBond(mb.id);
        mol.addHaptic(metal.id, [nb[i].id, nb[j].id]);
        return metallacyclopropanesToEta2(mol); // neighbours changed: start over
      }
    }
  }
}

/**
 * Lays out every coordination centre of the drawing (or the metals in `only`) on its template
 * (see above); the placeholder M ("M = Ti, Zr, Hf") counts as a metal. Metals with a
 * closed η ring (Cp, η6-arene) keep their layout. Returns the metals that were laid out, so
 * that their parts are not turned afterwards (their bonds already lie on the grid).
 */
/**
 * `keepDrawn`: Clean of a drawing: a centre drawn square planar (plain bonds about 90° apart)
 * stays square planar for any metal. Not for structures from SMILES, whose first layout says
 * nothing about the geometry.
 */
/**
 * Stereo of a centre given in SMILES (@SP, @OH): donor atoms that must be trans, and three
 * mutually cis donors with the sign of their handedness (x right, y up, z towards the viewer).
 */
export interface CentreStereo {
  trans: [number, number][];
  chiral?: { ids: [number, number, number]; sign: 1 | -1 };
}

export function layoutCoordinationCentres(mol: Molecule, only?: ReadonlySet<number>, keepDrawn = false, stereo?: ReadonlyMap<number, CentreStereo>): Set<number> {
  const done = new Set<number>();
  /** Atoms whose place is fixed by a centre laid out before (bridging ligands, the next metal). */
  const pinned = new Set<number>();
  const metals = [...mol.atoms.values()]
    .filter((a) => isCentre(a.el) && (!only || only.has(a.id)))
    .sort((p, q) => arms(mol, q.id).length - arms(mol, p.id).length || p.id - q.id);
  for (const metal of metals) {
    if (layoutCentre(mol, metal.id, pinned, keepDrawn, stereo?.get(metal.id))) {
      done.add(metal.id);
      pinned.add(metal.id);
      for (const arm of arms(mol, metal.id)) for (const id of arm.atoms) pinned.add(id);
    }
  }
  return done;
}

/** Four plain (not wedged) metal–ligand bonds whose directions are about 90° apart. */
function drawnSquarePlanar(mol: Molecule, list: Arm[], current: number[]): boolean {
  if (list.some((arm) => arm.bond === undefined || mol.bonds.get(arm.bond)!.stereo !== 'none')) return false;
  const a = [...current].sort((p, q) => p - q);
  const gaps = a.map((x, i) => (i + 1 < a.length ? a[i + 1] - x : a[0] + 2 * Math.PI - x));
  return gaps.every((g) => Math.abs(g - Math.PI / 2) < (25 * Math.PI) / 180);
}

/** Cost of a layout in which equal ligands are not mirror images of each other (≈ 50° turn of one ligand). */
const SYMMETRY_PENALTY = 0.8;
/** Cost of a cis arrangement when the trans isomer is the more symmetric one (SMILES without stereo). */
const TRANS_PENALTY = 30;

/**
 * The two ligands that should be trans for the most symmetric isomer: four or more equal
 * ligands and either two different single ones (M(CO)4XY) or one equal pair (ML4X2).
 */
export function transPair(keys: string[]): [number, number] | null {
  if (keys.length !== 4 && keys.length !== 6) return null;
  const count = new Map<string, number[]>();
  keys.forEach((k, i) => count.set(k, [...(count.get(k) ?? []), i]));
  const groups = [...count.values()].sort((a, b) => b.length - a.length);
  if (groups[0].length !== keys.length - 2) return null;
  const rest = groups.slice(1).flat();
  return rest.length === 2 ? [rest[0], rest[1]] : null;
}

/** Cost of breaking stereo written in the SMILES: more than any layout preference. */
const STEREO_PENALTY = 1000;

/** Sign of the triple product of three sites in space (x right, y up, z towards the viewer). */
function handedness(three: Site[]): 1 | -1 | 0 {
  const v = three.map((st) => {
    const [c, sn] = [Math.cos(rad(st.deg)), -Math.sin(rad(st.deg))];
    const z = st.stereo === 'wedge' ? 0.7 : st.stereo === 'hash' ? -0.7 : 0;
    const f = z ? 0.7 : 1;
    return [c * f, sn * f, z];
  });
  const [a, b, c] = v;
  const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  return Math.abs(det) < 1e-6 ? 0 : det > 0 ? 1 : -1;
}

/** Whether two sites of a template lie opposite each other in space (trans). */
export function isTrans(a: Site, b: Site): boolean {
  if (Math.abs(Math.abs(wrap(rad(a.deg - b.deg))) - Math.PI) > 0.05) return false;
  return (a.stereo === 'none' && b.stereo === 'none') || (a.stereo === 'wedge' && b.stereo === 'hash') || (a.stereo === 'hash' && b.stereo === 'wedge');
}

/** What makes two ligands equal for the symmetry rule: donor atoms, bond to the metal, fragment. */
function ligandKey(mol: Molecule, arm: Arm, metal: number): string {
  const donors = arm.atoms.map((id) => mol.atom(id).abbr ?? mol.atom(id).el).sort().join(',');
  const bond = arm.bond !== undefined ? `${mol.bonds.get(arm.bond)!.kind}${mol.bonds.get(arm.bond)!.order}` : `η${arm.atoms.length}`;
  const frag = [...arm.tree]
    .filter((id) => id !== metal)
    .map((id) => {
      const a = mol.atom(id);
      return `${a.abbr ?? a.el}${a.charge || ''}`;
    })
    .sort()
    .join('');
  return `${donors}|${bond}|${frag}`;
}

function arms(mol: Molecule, metal: number): Arm[] {
  const out: Arm[] = [];
  for (const b of mol.bondsOf(metal)) {
    if (b.kind === 'dashed' || b.kind === 'dotted') continue;
    const lig = b.a === metal ? b.b : b.a;
    out.push({ atoms: [lig], bond: b.id, tree: new Set() });
  }
  for (const h of mol.haptics.values()) if (h.metal === metal) out.push({ atoms: [...h.atoms], haptic: h.id, tree: new Set() });
  for (const arm of out) arm.tree = fragment(mol, arm.atoms, metal);
  return out;
}

function layoutCentre(mol: Molecule, metalId: number, pinned: Set<number>, keepDrawn = false, given?: CentreStereo): boolean {
  const metal = mol.atom(metalId);
  const list = arms(mol, metalId);
  // A single ligand (organolithium, a placeholder) has nothing to arrange; the rest of the
  // molecule is not turned about it.
  if (list.length < 2) return false;
  // Closed η rings (sandwich, half-sandwich) have their own perspective layout.
  for (const arm of list) if (arm.haptic !== undefined && arm.atoms.length > 2 && isClosedRing(mol, arm.atoms)) return false;
  let vs = variants(metal.el, list.length);
  if (!vs.length) return false;

  // Ligands sharing atoms belong to one chelate (or bridge to another centre).
  const groupOf = list.map((_, i) => i);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if ([...list[i].tree].some((id) => list[j].tree.has(id))) {
        const g = groupOf[j];
        for (let k = 0; k < list.length; k++) if (groupOf[k] === g) groupOf[k] = groupOf[i];
      }
    }
  }
  const inChelate = list.map((_, i) => groupOf.filter((g) => g === groupOf[i]).length > 1);
  const centre = (arm: Arm): Point => mol.centroid(arm.atoms);
  const current = list.map((arm) => {
    const c = centre(arm);
    return Math.atan2(c.y - metal.y, c.x - metal.x);
  });
  const isPinned = list.map((arm) => arm.atoms.every((id) => pinned.has(id)));
  // Four ligands drawn flat as a cross (plain bonds, about 90° apart, e.g. the square-planar
  // template or a hand-drawn Pt complex) stay square planar: Clean does not make them
  // tetrahedral, whatever the metal (Leon 2026-12-12).
  if (keepDrawn && list.length === 4 && !inChelate.some(Boolean) && drawnSquarePlanar(mol, list, current)) vs = vs.map((v) => (v.sites.every((x) => x.stereo === 'none') && v.penalty ? { ...v, penalty: 0 } : { ...v, penalty: (v.penalty ?? 0) + 40 }));
  // Equal ligands (same donor and fragment) should sit symmetrically: there must be a mirror
  // line through the metal that maps every ligand onto an equal one. A small cost only, so a
  // drawn isomer (cis/trans) is never changed for it.
  const keys = list.map((arm) => ligandKey(mol, arm, metalId));
  const symmetric = new Set(keys).size < keys.length;
  // From SMILES without stereo (not Clean): the most symmetric isomer (Leon 2026-12-13). Two
  // special ligands among equal ones go trans (M(CO)4XY: X trans to Y; ML4X2: trans-X2).
  // Stereo written in the SMILES (@SP, @OH) wins: its trans pairs and handedness are kept.
  const armOf = (id: number) => list.findIndex((arm) => arm.bond !== undefined && arm.atoms[0] === id);
  const givenTrans = (given?.trans ?? []).map(([x, y]) => [armOf(x), armOf(y)] as const).filter(([x, y]) => x >= 0 && y >= 0);
  const givenChiral = given?.chiral ? { arms: given.chiral.ids.map(armOf), sign: given.chiral.sign } : null;
  const pair = keepDrawn || givenTrans.length ? null : transPair(keys);

  // Best variant, rotation, mirror and assignment of ligands to sites.
  let best: { cost: number; sites: Site[]; perm: number[] } | null = null;
  const n = list.length;
  const perms = permutations(n);
  for (const v of vs) {
    if (v.forChelate && !inChelate.some(Boolean)) continue;
    for (const rot of v.rotations) {
      for (const mirror of v.mirror ? [false, true] : [false]) {
        const sites = v.sites.map((s) => ({ deg: (mirror ? 180 - s.deg : s.deg) + rot, stereo: s.stereo, ring: s.ring }));
        // Prefer the template as drawn: small cost for turning it.
        const base = (v.penalty ?? 0) + (rot % 360 === 0 ? 0 : 0.05) + (mirror ? 0.01 : 0);
        for (const perm of perms) {
          let cost = base;
          for (let i = 0; i < n && (!best || cost < best.cost); i++) {
            const s = sites[perm[i]];
            const d = wrap(rad(s.deg) - current[i]);
            cost += (isPinned[i] ? 100 : 1) * d * d;
            // Ring ligands and η bonds stay in the plane.
            if (s.stereo !== 'none' && !(s.ring && inChelate[i]) && (inChelate[i] || list[i].haptic !== undefined)) cost += 50;
            // A multiple bond (Ni=C=O) cannot be drawn as a wedge.
            if (s.stereo !== 'none' && list[i].bond !== undefined && mol.bonds.get(list[i].bond!)!.order > 1) cost += 50;
            // η bonds lie on a horizontal line, else a vertical one.
            if (list[i].haptic !== undefined) cost += Math.abs(Math.sin(rad(s.deg))) < 1e-6 ? 0 : Math.abs(Math.cos(rad(s.deg))) < 1e-6 ? 6 : 8;
          }
          // Two donors of one chelate go to neighbouring (cis) sites.
          for (let i = 0; i < n && (!best || cost < best.cost); i++) {
            for (let j = i + 1; j < n; j++) {
              if (groupOf[i] !== groupOf[j]) continue;
              const a = Math.abs(wrap(rad(sites[perm[i]].deg - sites[perm[j]].deg)));
              // In the flat fallbacks only directly neighbouring directions are cis.
              if (a > rad(v.penalty ? 75 : 125)) cost += 100;
              else cost += 0.2 * a * a;
            }
          }
          if (symmetric && (!best || cost < best.cost)) {
            const at = list.map((_, i) => sites[perm[i]]);
            // Wedge and hash may swap too: the picture is then symmetric up to front and back.
            const swap = (st: string) => (st === 'wedge' ? 'hash' : st === 'hash' ? 'wedge' : st);
            const mirrored = (flip: (deg: number) => number, sw: boolean) =>
              at.every((si, i) =>
                at.some((sj, j) => keys[j] === keys[i] && sj.stereo === (sw ? swap(si.stereo) : si.stereo) && Math.abs(wrap(rad(flip(si.deg) - sj.deg))) < 0.02),
              );
            // Mirror lines through the metal: horizontal, vertical and the two diagonals.
            if (![0, 45, 90, 135].some((ax) => mirrored((d) => 2 * ax - d, false) || mirrored((d) => 2 * ax - d, true))) cost += SYMMETRY_PENALTY;
          }
          if (pair && (!best || cost < best.cost) && !isTrans(sites[perm[pair[0]]], sites[perm[pair[1]]])) cost += TRANS_PENALTY;
          for (const [x, y] of givenTrans) if (!isTrans(sites[perm[x]], sites[perm[y]])) cost += STEREO_PENALTY;
          if (givenChiral && givenChiral.arms.every((x) => x >= 0) && handedness(givenChiral.arms.map((x) => sites[perm[x]])) !== givenChiral.sign) cost += STEREO_PENALTY;
          if (!best || cost < best.cost) best = { cost, sites, perm };
        }
      }
    }
  }
  if (!best) return false;
  const target = list.map((_, i) => best!.sites[best!.perm[i]]);

  // Place the ligands: single ligands rigidly, chelates by fixing their donors and relaxing the ring.
  const groups = new Map<number, number[]>();
  groupOf.forEach((g, i) => groups.set(g, [...(groups.get(g) ?? []), i]));
  const single: number[] = [];
  const chelates: number[][] = [];
  for (const members of groups.values()) {
    if (members.length === 1 && !isPinned[members[0]]) single.push(members[0]);
    else chelates.push(members);
  }
  for (const i of single) placeRigid(mol, metal, list[i], rad(target[i].deg));
  spreadBulky(mol, metal, single.map((i) => list[i]));
  if (chelates.length) {
    const relaxIds = new Set<number>([metal.id]);
    const fixed = new Set<number>([metal.id]);
    for (const members of chelates) {
      for (const id of placeChelate(mol, metal, members.map((i) => ({ arm: list[i], angle: rad(target[i].deg), pinned: isPinned[i] })), pinned, fixed)) relaxIds.add(id);
    }
    // The other ligands' atoms near the metal keep the rings off them.
    for (const i of single) for (const id of list[i].atoms) {
      relaxIds.add(id);
      fixed.add(id);
    }
    relax(mol, [...relaxIds], fixed);
    squareFourRings(mol, metal.id, pinned);
  }
  // Wedges and hashes from the template (narrow end at the metal); plain bonds elsewhere.
  list.forEach((arm, i) => {
    if (arm.bond === undefined) return;
    const b = mol.bonds.get(arm.bond)!;
    if (b.order !== 1 || !['none', 'wedge', 'hash'].includes(b.stereo)) return;
    const want = target[i].stereo;
    if (want === 'none') return void (b.stereo = 'none');
    if (b.kind === 'covalent') {
      if (b.a !== metalId) [b.a, b.b] = [b.b, b.a];
      b.stereo = want;
    } else if (b.kind === 'dative' && b.b === metalId) b.stereo = want;
  });
  return true;
}

function isClosedRing(mol: Molecule, atoms: number[]): boolean {
  return mol.rings().some((r) => r.length === atoms.length && r.every((x) => atoms.includes(x)));
}

const permCache = new Map<number, number[][]>();
function permutations(n: number): number[][] {
  const cached = permCache.get(n);
  if (cached) return cached;
  const out: number[][] = [];
  const rec = (cur: number[], rest: number[]) => {
    if (!rest.length) return void out.push(cur);
    rest.forEach((x, i) => rec([...cur, x], [...rest.slice(0, i), ...rest.slice(i + 1)]));
  };
  rec([], Array.from({ length: n }, (_, i) => i));
  permCache.set(n, out);
  return out;
}

/** Turns a ligand rigidly about the metal onto `angle` and slides it to the template distance. */
function placeRigid(mol: Molecule, metal: Point, arm: Arm, angle: number): void {
  const pts = [...arm.tree].map((id) => mol.atom(id));
  const c = mol.centroid(arm.atoms);
  const delta = angle - Math.atan2(c.y - metal.y, c.x - metal.x);
  turn(pts, metal, delta);
  if (arm.haptic !== undefined && arm.atoms.length >= 2) {
    // The η bond meets the π system across: its atoms perpendicular to the η line.
    const [p, q] = [mol.atom(arm.atoms[0]), mol.atom(arm.atoms[arm.atoms.length - 1])];
    const now = Math.atan2(q.y - p.y, q.x - p.x);
    let d = wrap(angle + Math.PI / 2 - now);
    if (Math.abs(d) > Math.PI / 2) d = wrap(d + Math.PI);
    turn(pts, mol.centroid(arm.atoms), d);
  }
  const c2 = mol.centroid(arm.atoms);
  const r = Math.hypot(c2.x - metal.x, c2.y - metal.y) || 1;
  const want = arm.haptic !== undefined ? ML_LABELLED : mlLength(mol, arm.atoms[0]);
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const move = want - r;
  for (const a of pts) {
    a.x += ux * move;
    a.y += uy * move;
  }
}

/**
 * Bulky ligands next to each other (PPh3 written out in full): a ligand whose atoms come too
 * close to another ligand's slides outwards along its bond, a little at a time.
 */
function spreadBulky(mol: Molecule, metal: Point, list: Arm[]): void {
  const trees = list.map((arm) => [...arm.tree].map((id) => mol.atom(id)));
  for (let it = 0; it < 20; it++) {
    let moved = false;
    for (let i = 0; i < list.length; i++) {
      const clash = trees.some((other, j) => j !== i && trees[i].some((a) => other.some((b) => Math.hypot(a.x - b.x, a.y - b.y) < 0.8)));
      if (!clash || trees[i].length < 2) continue;
      const c = mol.centroid(list[i].atoms);
      const r = Math.hypot(c.x - metal.x, c.y - metal.y) || 1;
      if (r > 3) continue;
      const [ux, uy] = [(c.x - metal.x) / r, (c.y - metal.y) / r];
      for (const a of trees[i]) {
        a.x += ux * 0.1;
        a.y += uy * 0.1;
      }
      moved = true;
    }
    if (!moved) break;
  }
}

function turn(pts: Point[], about: Point, delta: number): void {
  const [cos, sin] = [Math.cos(delta), Math.sin(delta)];
  for (const a of pts) {
    const dx = a.x - about.x;
    const dy = a.y - about.y;
    a.x = about.x + dx * cos - dy * sin;
    a.y = about.y + dx * sin + dy * cos;
  }
}

/**
 * A chelate (or bridge): the donor atoms go to their sites and the fragment is moved rigidly
 * to fit them. Returns its atoms; the caller relaxes them (bond lengths, ring angles, no atoms
 * on top of each other) with the donors, the metal and atoms placed earlier held fixed (they
 * are added to `fixed`).
 */
function placeChelate(
  mol: Molecule,
  metal: Point & { id: number },
  members: { arm: Arm; angle: number; pinned: boolean }[],
  pinned: Set<number>,
  fixed: Set<number>,
): Set<number> {
  // Ligands already placed by another centre (a bridge to it) are not moved, nor is what lies
  // beyond them.
  const atoms = new Set<number>();
  for (const m of members) if (!m.pinned) for (const id of m.arm.tree) atoms.add(id);
  for (const m of members) if (m.pinned) for (const id of m.arm.tree) atoms.delete(id);
  for (const m of members) for (const id of m.arm.atoms) atoms.add(id);
  const donors = members.map((m) => {
    const id = m.arm.atoms[0];
    const len = mlLength(mol, id);
    return { id, to: m.pinned ? { x: mol.atom(id).x, y: mol.atom(id).y } : { x: metal.x + Math.cos(m.angle) * len, y: metal.y + Math.sin(m.angle) * len } };
  });
  // Rigid fit of the whole fragment onto the donor sites (with the metal as a fixed point).
  const old = [metal, ...donors.map((d) => mol.atom(d.id))].map((p) => ({ x: p.x, y: p.y }));
  const fresh = [metal, ...donors.map((d) => d.to)];
  const f = rigidFit(old, fresh);
  const movable = [...atoms].filter((id) => !pinned.has(id));
  for (const id of movable) Object.assign(mol.atom(id), f(mol.atom(id)));
  for (const d of donors) Object.assign(mol.atom(d.id), d.to);
  // A ring that came out folded in towards the metal is turned over onto the outside.
  if (donors.length === 2) {
    const [p, q] = donors.map((d) => d.to);
    const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    const ul = Math.hypot(mid.x - metal.x, mid.y - metal.y) || 1;
    const u = { x: (mid.x - metal.x) / ul, y: (mid.y - metal.y) / ul };
    const rest = movable.filter((id) => !donors.some((d) => d.id === id));
    const proj = rest.reduce((sum, id) => sum + (mol.atom(id).x - mid.x) * u.x + (mol.atom(id).y - mid.y) * u.y, 0);
    if (rest.length && proj < 0) {
      const lx = q.x - p.x;
      const ly = q.y - p.y;
      const ll = lx * lx + ly * ly || 1;
      for (const id of rest) {
        const a = mol.atom(id);
        const t = ((a.x - p.x) * lx + (a.y - p.y) * ly) / ll;
        const fx = p.x + t * lx;
        const fy = p.y + t * ly;
        a.x = 2 * fx - a.x;
        a.y = 2 * fy - a.y;
      }
    }
  }
  for (const d of donors) fixed.add(d.id);
  for (const id of atoms) if (pinned.has(id)) fixed.add(id);
  return atoms;
}

/**
 * A four-membered metallacycle (metal, donor, X, donor) with the donors at a right angle is
 * drawn as a square, as in the Red Book: X goes to the fourth corner, and the substituents of the
 * ring atoms point straight outwards (along the outer bisector of their corner).
 */
function squareFourRings(mol: Molecule, metalId: number, pinned: Set<number>): void {
  const M = mol.atom(metalId);
  for (const ring of mol.rings()) {
    if (ring.length !== 4 || !ring.includes(metalId)) continue;
    const i = ring.indexOf(metalId);
    const [d1, x, d2] = [ring[(i + 1) % 4], ring[(i + 2) % 4], ring[(i + 3) % 4]].map((id) => mol.atom(id));
    if ([d1, x, d2].some((a) => pinned.has(a.id) || isMetal(a.el))) continue;
    const u = { x: d1.x - M.x, y: d1.y - M.y };
    const v = { x: d2.x - M.x, y: d2.y - M.y };
    const cos = (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1);
    if (Math.abs(cos) > 0.2) continue;
    const ringSet = new Set(ring);
    const move = (id: number, dx: number, dy: number) => {
      for (const t of outsideTree(mol, id, ringSet)) {
        const a = mol.atom(t);
        a.x += dx;
        a.y += dy;
      }
    };
    const nx = d1.x + d2.x - M.x;
    const ny = d1.y + d2.y - M.y;
    move(x.id, nx - x.x, ny - x.y);
    Object.assign(x, { x: nx, y: ny });
    // Substituents outwards along the corner's outer bisector (two: ±30° about it).
    for (const r of [d1, x, d2]) {
      const [p, q] = mol.neighbors(r.id).filter((n) => ringSet.has(n.id));
      const e = (o: Point) => {
        const l = Math.hypot(r.x - o.x, r.y - o.y) || 1;
        return { x: (r.x - o.x) / l, y: (r.y - o.y) / l };
      };
      const b = { x: e(p).x + e(q).x, y: e(p).y + e(q).y };
      const base = Math.atan2(b.y, b.x);
      const subs = mol.neighbors(r.id).filter((n) => !ringSet.has(n.id) && !pinned.has(n.id));
      const spread = subs.length === 2 ? [-Math.PI / 6, Math.PI / 6] : subs.length === 1 ? [0] : [];
      const now = subs.map((n) => Math.atan2(Math.sin(Math.atan2(n.y - r.y, n.x - r.x) - base), Math.cos(Math.atan2(n.y - r.y, n.x - r.x) - base)));
      const order = subs.map((_, k) => k).sort((a, c) => now[a] - now[c]);
      order.forEach((si, k) => {
        if (k >= spread.length) return;
        const sub = subs[si];
        const len = Math.hypot(sub.x - r.x, sub.y - r.y) || 1;
        const target = base + spread[k];
        const turn = target - Math.atan2(sub.y - r.y, sub.x - r.x);
        const [c, sn] = [Math.cos(turn), Math.sin(turn)];
        for (const t of outsideTree(mol, sub.id, new Set([...ringSet]))) {
          if (t === sub.id) continue;
          const a = mol.atom(t);
          const [dx, dy] = [a.x - sub.x, a.y - sub.y];
          a.x = r.x + Math.cos(target) * len + dx * c - dy * sn;
          a.y = r.y + Math.sin(target) * len + dx * sn + dy * c;
        }
        Object.assign(sub, { x: r.x + Math.cos(target) * len, y: r.y + Math.sin(target) * len });
      });
    }
  }
}

/** `start` and every atom reachable from it without entering `stop`. */
function outsideTree(mol: Molecule, start: number, stop: Set<number>): number[] {
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const n of mol.neighbors(cur)) {
      if (seen.has(n.id) || stop.has(n.id)) continue;
      seen.add(n.id);
      stack.push(n.id);
    }
  }
  return [...seen];
}

/** Least-squares rigid motion taking `from` onto `to` (rotation + translation). */
function rigidFit(from: Point[], to: Point[]): (p: Point) => Point {
  const n = from.length;
  const mean = (ps: Point[]) => ({ x: ps.reduce((s, p) => s + p.x, 0) / n, y: ps.reduce((s, p) => s + p.y, 0) / n });
  const cf = mean(from);
  const ct = mean(to);
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const a = { x: from[i].x - cf.x, y: from[i].y - cf.y };
    const b = { x: to[i].x - ct.x, y: to[i].y - ct.y };
    sxx += a.x * b.x + a.y * b.y;
    sxy += a.x * b.y - a.y * b.x;
  }
  const t = Math.atan2(sxy, sxx);
  const [c, s] = [Math.cos(t), Math.sin(t)];
  return (p) => {
    const x = p.x - cf.x;
    const y = p.y - cf.y;
    return { x: ct.x + x * c - y * s, y: ct.y + x * s + y * c };
  };
}

/**
 * Relaxes the atoms `ids` (except `fixed`) by gradient descent on a simple force field: bond
 * lengths (1, metal–ligand bonds their template length), angles (regular polygon inside rings,
 * evenly spread otherwise, linear at triple bonds) as 1-3 distances, and a soft repulsion
 * between atoms that are not bonded.
 */
export function relax(mol: Molecule, ids: number[], fixed: Set<number>, iterations = 600): void {
  const set = new Set(ids);
  const idx = new Map(ids.map((id, i) => [id, i]));
  const P = ids.map((id) => ({ x: mol.atom(id).x, y: mol.atom(id).y }));
  const springs: { i: number; j: number; l: number; w: number }[] = [];
  const len = new Map<string, number>();
  const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  for (const b of mol.bonds.values()) {
    if (!set.has(b.a) || !set.has(b.b) || b.kind === 'dashed' || b.kind === 'dotted') continue;
    const ma = isMetal(mol.atom(b.a).el);
    const mb = isMetal(mol.atom(b.b).el);
    const l = ma && !mb ? mlLength(mol, b.b) : mb && !ma ? mlLength(mol, b.a) : ma && mb ? ML_LABELLED : 1;
    len.set(key(b.a, b.b), l);
    springs.push({ i: idx.get(b.a)!, j: idx.get(b.b)!, l, w: 1 });
  }
  const rings = mol.rings().filter((r) => r.every((x) => set.has(x)));
  const near = new Set<string>(len.keys());
  for (const c of ids) {
    if (isMetal(mol.atom(c).el)) continue;
    const nb = mol.neighbors(c).map((a) => a.id).filter((x) => set.has(x));
    for (let p = 0; p < nb.length; p++) {
      for (let q = p + 1; q < nb.length; q++) {
        const [i, j] = [nb[p], nb[q]];
        const ring = rings.filter((r) => r.includes(c) && r.includes(i) && r.includes(j)).sort((x, y) => x.length - y.length)[0];
        let theta: number;
        if (ring) theta = (Math.PI * (ring.length - 2)) / ring.length;
        else if (mol.bondsOf(c).some((b) => b.order === 3) || (nb.length === 2 && mol.bondsOf(c).filter((b) => b.order === 2).length === 2)) theta = Math.PI;
        else theta = nb.length >= 4 ? Math.PI / 2 : (2 * Math.PI) / Math.max(nb.length, 3);
        // Ring angles are a compromise with the metal's fixed bite angle: they count less.
        const li = len.get(key(c, i)) ?? 1;
        const lj = len.get(key(c, j)) ?? 1;
        const l = Math.sqrt(li * li + lj * lj - 2 * li * lj * Math.cos(theta));
        springs.push({ i: idx.get(i)!, j: idx.get(j)!, l, w: ring ? 0.3 : 0.5 });
        near.add(key(i, j));
      }
    }
  }
  const pairs: [number, number][] = [];
  for (let p = 0; p < ids.length; p++) for (let q = p + 1; q < ids.length; q++) if (!near.has(key(ids[p], ids[q]))) pairs.push([p, q]);
  const free = ids.map((id) => !fixed.has(id));
  for (let it = 0; it < iterations; it++) {
    const g = P.map(() => ({ x: 0, y: 0 }));
    for (const s of springs) {
      const dx = P[s.j].x - P[s.i].x;
      const dy = P[s.j].y - P[s.i].y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const f = (s.w * (d - s.l)) / d;
      g[s.i].x += f * dx;
      g[s.i].y += f * dy;
      g[s.j].x -= f * dx;
      g[s.j].y -= f * dy;
    }
    for (const [p, q] of pairs) {
      const dx = P[q].x - P[p].x;
      const dy = P[q].y - P[p].y;
      const d = Math.hypot(dx, dy) || 1e-6;
      if (d >= 1.6) continue;
      const f = (-0.3 * (1.6 - d)) / d;
      g[p].x += f * dx;
      g[p].y += f * dy;
      g[q].x -= f * dx;
      g[q].y -= f * dy;
    }
    const step = 0.25;
    for (let k = 0; k < P.length; k++) {
      if (!free[k]) continue;
      P[k].x += step * g[k].x;
      P[k].y += step * g[k].y;
    }
  }
  ids.forEach((id, k) => {
    if (free[k]) Object.assign(mol.atom(id), P[k]);
  });
}
