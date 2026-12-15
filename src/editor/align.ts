import { moveArrow, type Molecule, type Point, type TextBox } from '../model/molecule';
import { arrowExtent } from '../render/arrows';
import { bounds, textBoxExtent } from '../render/render';
import { shapeExtent } from '../render/shapes';
import type { DrawingStyle } from '../render/style';
import { numberOf, structuresOf } from './numbers';

/**
 * Classic align, distribute and mirror for several selected objects (structures, scheme
 * arrows, text boxes, shapes). A structure counts as one object; when only some of its atoms
 * are selected, those atoms are its reference (their middle is aligned), but the whole
 * structure moves. Compound numbers move with their structure.
 */

/** What is selected, by kind. */
export interface ObjectSelection {
  atoms: number[];
  arrows: Iterable<number>;
  texts: Iterable<number>;
  shapes: Iterable<number>;
  curves?: Iterable<number>;
}

interface Obj {
  kind: 'structure' | 'arrow' | 'text' | 'shape';
  ids: number[];
  /** Reference box in model units (what is aligned). */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function objects(mol: Molecule, style: DrawingStyle, sel: ObjectSelection): Obj[] {
  const k = style.bondLength;
  const out: Obj[] = [];
  const ref = new Set(sel.atoms);
  for (const comp of structuresOf(mol, sel.atoms)) {
    const marked = comp.filter((id) => ref.has(id));
    if (marked.length < comp.length) {
      const xs = marked.map((id) => mol.atom(id).x);
      const ys = marked.map((id) => mol.atom(id).y);
      out.push({ kind: 'structure', ids: comp, x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) });
    } else {
      const b = bounds(mol.subset(comp), style);
      out.push({ kind: 'structure', ids: comp, x1: b.x / k, y1: b.y / k, x2: (b.x + b.w) / k, y2: (b.y + b.h) / k });
    }
  }
  for (const id of sel.arrows) {
    const a = mol.arrows.get(id);
    if (!a) continue;
    // The arrow itself (not its conditions) is what lines up.
    const e = arrowExtent({ ...a, above: undefined, below: undefined }, style);
    out.push({ kind: 'arrow', ids: [id], x1: e.x1 / k, y1: e.y1 / k, x2: e.x2 / k, y2: e.y2 / k });
  }
  for (const id of sel.texts) {
    const t = mol.texts.get(id);
    if (!t || t.kind === 'number') continue;
    const e = textBoxExtent(t, style);
    out.push({ kind: 'text', ids: [id], x1: e.x1 / k, y1: e.y1 / k, x2: e.x2 / k, y2: e.y2 / k });
  }
  for (const id of sel.shapes) {
    const s = mol.shapes.get(id);
    if (!s) continue;
    const e = shapeExtent(s, style);
    out.push({ kind: 'shape', ids: [id], x1: e.x1 / k, y1: e.y1 / k, x2: e.x2 / k, y2: e.y2 / k });
  }
  return out;
}

function move(mol: Molecule, o: Obj, d: Point): void {
  if (Math.abs(d.x) < 1e-9 && Math.abs(d.y) < 1e-9) return;
  if (o.kind === 'structure') {
    for (const id of o.ids) {
      const a = mol.atom(id);
      a.x += d.x;
      a.y += d.y;
    }
    const n = numberOf(mol, o.ids);
    if (n) [n.x, n.y] = [n.x + d.x, n.y + d.y];
    for (const b of mol.brackets.values()) {
      const inside = mol.atomsInBracket(b);
      if (inside.length && inside.every((id) => o.ids.includes(id))) [b.x1, b.x2, b.y1, b.y2] = [b.x1 + d.x, b.x2 + d.x, b.y1 + d.y, b.y2 + d.y];
    }
    // Free ends of curved arrows drawn on this structure go along.
    for (const c of mol.curves.values()) {
      const on = (e: (typeof c)['from']) => ('atom' in e && o.ids.includes(e.atom)) || ('bond' in e && o.ids.includes(mol.bonds.get(e.bond)?.a ?? -1));
      if (!on(c.from) && !on(c.to)) continue;
      for (const e of [c.from, c.to]) if ('x' in e) [e.x, e.y] = [e.x + d.x, e.y + d.y];
    }
  } else if (o.kind === 'arrow') moveArrow(mol.arrows.get(o.ids[0])!, d.x, d.y);
  else if (o.kind === 'text') {
    const t = mol.texts.get(o.ids[0])!;
    [t.x, t.y] = [t.x + d.x, t.y + d.y];
  } else {
    const s = mol.shapes.get(o.ids[0])!;
    [s.x1, s.x2, s.y1, s.y2] = [s.x1 + d.x, s.x2 + d.x, s.y1 + d.y, s.y2 + d.y];
  }
}

export type AlignMode = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom';

/**
 * Aligns the selected objects on the edge or middle of their common box. Returns the number of
 * objects (fewer than two: nothing done).
 */
export function alignObjects(mol: Molecule, style: DrawingStyle, sel: ObjectSelection, mode: AlignMode): number {
  const objs = objects(mol, style, sel);
  if (objs.length < 2) return 0;
  const box = {
    x1: Math.min(...objs.map((o) => o.x1)),
    y1: Math.min(...objs.map((o) => o.y1)),
    x2: Math.max(...objs.map((o) => o.x2)),
    y2: Math.max(...objs.map((o) => o.y2)),
  };
  for (const o of objs) {
    const d = { x: 0, y: 0 };
    if (mode === 'left') d.x = box.x1 - o.x1;
    else if (mode === 'right') d.x = box.x2 - o.x2;
    else if (mode === 'centerX') d.x = (box.x1 + box.x2) / 2 - (o.x1 + o.x2) / 2;
    else if (mode === 'top') d.y = box.y1 - o.y1;
    else if (mode === 'bottom') d.y = box.y2 - o.y2;
    else d.y = (box.y1 + box.y2) / 2 - (o.y1 + o.y2) / 2;
    move(mol, o, d);
  }
  return objs.length;
}

/**
 * Even spacing: the first and last object (by position) stay, the others move so that the gaps
 * between neighbouring boxes are equal. Needs three objects.
 */
export function distributeObjects(mol: Molecule, style: DrawingStyle, sel: ObjectSelection, axis: 'x' | 'y'): number {
  const objs = objects(mol, style, sel);
  if (objs.length < 3) return 0;
  const lo = (o: Obj) => (axis === 'x' ? o.x1 : o.y1);
  const hi = (o: Obj) => (axis === 'x' ? o.x2 : o.y2);
  objs.sort((p, q) => lo(p) + hi(p) - lo(q) - hi(q));
  const span = hi(objs[objs.length - 1]) - lo(objs[0]);
  const sizes = objs.reduce((s, o) => s + hi(o) - lo(o), 0);
  const gap = (span - sizes) / (objs.length - 1);
  let at = hi(objs[0]) + gap;
  for (const o of objs.slice(1, -1)) {
    const dv = at - lo(o);
    move(mol, o, axis === 'x' ? { x: dv, y: 0 } : { x: 0, y: dv });
    at += hi(o) - lo(o) + gap;
  }
  return objs.length;
}

/** Mirrors an angle in degrees: across a vertical line (horizontal flip) or a horizontal one. */
const flipAngle = (deg: number | undefined, axis: 'x' | 'y'): number | undefined =>
  deg === undefined ? undefined : axis === 'x' ? ((((180 - deg + 180) % 360) + 360) % 360) - 180 : -deg;

/**
 * Mirrors the selection (or everything) about the middle of its box (a selected part of a
 * structure joined to the rest at one atom: about that atom): 'x' = horizontal flip
 * (left ↔ right), 'y' = vertical flip. The result is the true mirror image: wedges stay wedges,
 * so every stereocentre (R/S) and the front/back sense of complexes is inverted. Texts and
 * labels are not mirrored, only moved; directions (H, charges, label sides, double-bond sides,
 * curved-arrow bulges, arrow handles) follow the flip.
 */
export function mirrorObjects(mol: Molecule, style: DrawingStyle, sel: ObjectSelection | null, axis: 'x' | 'y'): boolean {
  const all = sel === null;
  // Only the selected atoms move: a selected part of a structure is mirrored on its own.
  const atoms = all ? [...mol.atoms.keys()] : [...sel.atoms].filter((id) => mol.atoms.has(id));
  const arrows = all ? [...mol.arrows.keys()] : [...sel.arrows];
  const texts = all ? [...mol.texts.keys()].filter((id) => mol.texts.get(id)!.kind !== 'number') : [...sel.texts];
  const shapes = all ? [...mol.shapes.keys()] : [...sel.shapes];
  const objs = objects(mol, style, { atoms, arrows, texts, shapes });
  if (!objs.length) return false;
  const atomSet = new Set(atoms);
  // A part joined to the rest of its structure at one atom turns about that atom, so its
  // bond to the rest keeps its length; otherwise the mirror line runs through the middle.
  const joints = new Set<number>();
  for (const b of mol.bonds.values()) {
    if (atomSet.has(b.a) !== atomSet.has(b.b)) joints.add(atomSet.has(b.a) ? b.a : b.b);
  }
  const onlyAtoms = !arrows.length && !texts.length && !shapes.length;
  const pivot = onlyAtoms && joints.size === 1 ? mol.atom([...joints][0]) : null;
  const c = pivot
    ? axis === 'x'
      ? pivot.x
      : pivot.y
    : axis === 'x'
      ? (Math.min(...objs.map((o) => o.x1)) + Math.max(...objs.map((o) => o.x2))) / 2
      : (Math.min(...objs.map((o) => o.y1)) + Math.max(...objs.map((o) => o.y2))) / 2;
  const f = (v: number) => 2 * c - v;
  const fp = (p: { x: number; y: number }) => {
    if (axis === 'x') p.x = f(p.x);
    else p.y = f(p.y);
  };
  // Compound numbers stay under their structure (x is the number's middle) when it is mirrored whole.
  for (const comp of structuresOf(mol, atoms)) {
    if (!comp.every((id) => atomSet.has(id))) continue;
    const n = numberOf(mol, comp);
    if (!n) continue;
    if (axis === 'x') n.x = f(n.x);
    else {
      const ys = comp.map((id) => mol.atom(id).y);
      n.y += f(Math.min(...ys)) - Math.max(...ys);
    }
  }
  for (const id of atoms) {
    const a = mol.atom(id);
    fp(a);
    a.hAngle = flipAngle(a.hAngle, axis);
    a.chargeAngle = flipAngle(a.chargeAngle, axis);
    a.isoAngle = flipAngle(a.isoAngle, axis);
    a.partialAngle = flipAngle(a.partialAngle, axis);
    a.labelAngle = flipAngle(a.labelAngle, axis);
    for (const k of ['hAngle', 'chargeAngle', 'isoAngle', 'partialAngle', 'labelAngle'] as const) if (a[k] === undefined) delete a[k];
  }
  // A double bond's second line stays on the same side of the structure (left of a→b flips).
  for (const b of mol.bonds.values()) if (atomSet.has(b.a) && atomSet.has(b.b) && (b.position === 1 || b.position === -1)) b.position = -b.position as 1 | -1;
  for (const br of mol.brackets.values()) {
    const inside = mol.atomsInBracket(br);
    if (!inside.length || !inside.every((id) => atomSet.has(id))) continue;
    if (axis === 'x') [br.x1, br.x2] = [Math.min(f(br.x1), f(br.x2)), Math.max(f(br.x1), f(br.x2))];
    else [br.y1, br.y2] = [Math.min(f(br.y1), f(br.y2)), Math.max(f(br.y1), f(br.y2))];
  }
  // Curved arrows on the mirrored atoms: their bulge side flips with them.
  for (const cv of mol.curves.values()) {
    const on = (e: (typeof cv)['from']) => ('atom' in e && atomSet.has(e.atom)) || ('bond' in e && atomSet.has(mol.bonds.get(e.bond)?.a ?? -1));
    const inSel = all || (sel?.curves && [...sel.curves].includes(cv.id));
    if (!inSel && !on(cv.from) && !on(cv.to)) continue;
    for (const e of [cv.from, cv.to]) if ('x' in e) fp(e);
    if (cv.bend !== undefined) cv.bend = -cv.bend;
  }
  for (const id of arrows) {
    const a = mol.arrows.get(id);
    if (!a) continue;
    if (axis === 'x') [a.x1, a.x2] = [f(a.x1), f(a.x2)];
    else [a.y1, a.y2] = [f(a.y1), f(a.y2)];
    for (const v of a.via ?? []) {
      fp(v);
      if (axis === 'x' && v.hx !== undefined) v.hx = -v.hx;
      if (axis === 'y' && v.hy !== undefined) v.hy = -v.hy;
      if (axis === 'x' && v.ix !== undefined) v.ix = -v.ix;
      if (axis === 'y' && v.iy !== undefined) v.iy = -v.iy;
    }
    for (const t of [a.t1, a.t2]) if (t) axis === 'x' ? (t.x = -t.x) : (t.y = -t.y);
  }
  const k = style.bondLength;
  for (const id of texts) {
    const t = mol.texts.get(id);
    if (!t) continue;
    // The box moves to its mirrored place; the text itself reads as before.
    const e = textBoxExtent(t, style);
    if (axis === 'x') t.x += f((e.x1 + e.x2) / 2 / k) - (e.x1 + e.x2) / 2 / k;
    else t.y += f((e.y1 + e.y2) / 2 / k) - (e.y1 + e.y2) / 2 / k;
  }
  for (const id of shapes) {
    const s = mol.shapes.get(id);
    if (!s) continue;
    if (axis === 'x') [s.x1, s.x2] = [f(s.x1), f(s.x2)];
    else [s.y1, s.y2] = [f(s.y1), f(s.y2)];
  }
  return true;
}

/** Factors the Scale command and the scale handle accept (10 % to 1000 %). */
export const SCALE_MIN = 0.1;
export const SCALE_MAX = 10;

/**
 * Scales the selection (or everything) by `factor` about `origin` (default: the middle of its
 * box). Positions scale: atoms, arrow ends and through points (with their tangents), shapes
 * (and rectangle corner radii), brackets around selected atoms, free ends of curved arrows and
 * text boxes (their corner moves; letters keep the style's size). Bonds that scale no longer have
 * the style's bond length (Leon 2026-12-13: allowed, with a hint). Returns the number of bonds
 * whose length changed.
 */
export function scaleObjects(mol: Molecule, style: DrawingStyle, sel: ObjectSelection | null, factor: number, origin?: Point): { objects: number; bonds: number } {
  const f = Math.max(SCALE_MIN, Math.min(SCALE_MAX, factor));
  const all = sel === null;
  const atoms = all ? [...mol.atoms.keys()] : [...sel.atoms].filter((id) => mol.atoms.has(id));
  const arrows = all ? [...mol.arrows.keys()] : [...sel.arrows].filter((id) => mol.arrows.has(id));
  const texts = all ? [...mol.texts.keys()] : [...sel.texts].filter((id) => mol.texts.has(id));
  const shapes = all ? [...mol.shapes.keys()] : [...sel.shapes].filter((id) => mol.shapes.has(id));
  const curves = all ? [...mol.curves.keys()] : [...(sel.curves ?? [])].filter((id) => mol.curves.has(id));
  const objs = objects(mol, style, { atoms, arrows, texts, shapes });
  if (!objs.length && !atoms.length) return { objects: 0, bonds: 0 };
  const o = origin ?? {
    x: (Math.min(...objs.map((b) => b.x1)) + Math.max(...objs.map((b) => b.x2))) / 2,
    y: (Math.min(...objs.map((b) => b.y1)) + Math.max(...objs.map((b) => b.y2))) / 2,
  };
  const sp = (p: { x: number; y: number }) => {
    p.x = o.x + (p.x - o.x) * f;
    p.y = o.y + (p.y - o.y) * f;
  };
  const atomSet = new Set(atoms);
  // Where each compound number sits: under the middle of its structure's drawn extent.
  const foot = (anchor: number) => {
    const comp = structuresOf(mol, [anchor])[0];
    if (!comp) return null;
    const part = mol.subset(comp);
    part.brackets.clear();
    const b = bounds(part, style);
    return { x: (b.x + b.w / 2) / style.bondLength, y: (b.y + b.h) / style.bondLength };
  };
  const numbers: { n: TextBox; before: Point }[] = [];
  for (const comp of structuresOf(mol, atoms)) {
    if (!comp.every((id) => atomSet.has(id))) continue;
    const n = numberOf(mol, comp);
    const before = n && !texts.includes(n.id) ? foot(n.anchor!) : null;
    if (n && before) numbers.push({ n, before });
  }
  for (const id of atoms) {
    const a = mol.atom(id);
    sp(a);
    if (typeof a.z === 'number') a.z *= f;
  }
  let bonds = 0;
  for (const b of mol.bonds.values()) if (atomSet.has(b.a) && atomSet.has(b.b)) bonds++;
  else if (atomSet.has(b.a) !== atomSet.has(b.b)) bonds++;
  for (const br of mol.brackets.values()) {
    const inside = mol.atomsInBracket(br);
    if (!inside.length || !inside.every((id) => atomSet.has(id))) continue;
    const p = { x: br.x1, y: br.y1 };
    const q = { x: br.x2, y: br.y2 };
    sp(p);
    sp(q);
    [br.x1, br.y1, br.x2, br.y2] = [p.x, p.y, q.x, q.y];
  }
  // Compound numbers of structures scaled whole stay under them (they keep their size).
  const k = style.bondLength;
  for (const { n, before } of numbers) {
    const after = foot(n.anchor!);
    if (!after) continue;
    n.x += after.x - before.x;
    n.y += after.y - before.y;
  }
  for (const id of arrows) {
    const a = mol.arrows.get(id)!;
    const p = { x: a.x1, y: a.y1 };
    const q = { x: a.x2, y: a.y2 };
    sp(p);
    sp(q);
    [a.x1, a.y1, a.x2, a.y2] = [p.x, p.y, q.x, q.y];
    for (const v of a.via ?? []) {
      sp(v);
      for (const key of ['hx', 'hy', 'ix', 'iy'] as const) if (v[key] !== undefined) v[key] = v[key]! * f;
    }
    for (const t of [a.t1, a.t2]) if (t) [t.x, t.y] = [t.x * f, t.y * f];
  }
  for (const id of texts) {
    const t = mol.texts.get(id)!;
    if (t.kind === 'number' && !all) continue;
    // The middle of the box goes to its scaled place; the letters keep their size.
    const e = textBoxExtent(t, style);
    const c = { x: (e.x1 + e.x2) / 2 / k, y: (e.y1 + e.y2) / 2 / k };
    const c0 = { ...c };
    sp(c);
    t.x += c.x - c0.x;
    t.y += c.y - c0.y;
  }
  for (const id of shapes) {
    const s = mol.shapes.get(id)!;
    const p = { x: s.x1, y: s.y1 };
    const q = { x: s.x2, y: s.y2 };
    sp(p);
    sp(q);
    [s.x1, s.y1, s.x2, s.y2] = [p.x, p.y, q.x, q.y];
    if (s.radius !== undefined) s.radius *= f;
  }
  const curveSet = new Set(curves);
  for (const c of mol.curves.values()) {
    const on = (e: (typeof c)['from']) => ('atom' in e && atomSet.has(e.atom)) || ('bond' in e && atomSet.has(mol.bonds.get(e.bond)?.a ?? -1));
    if (!curveSet.has(c.id) && !on(c.from) && !on(c.to)) continue;
    for (const e of [c.from, c.to]) if ('x' in e) sp(e);
  }
  return { objects: objs.length + (objs.length ? 0 : atoms.length ? 1 : 0), bonds };
}

/** Box (model units) around the selected objects (whole structures where only part is selected: the selected atoms), or null. */
/** The box of each object (structure, arrow, text, shape) of a selection, in model units. */
export function objectBoxes(mol: Molecule, style: DrawingStyle, sel: ObjectSelection): { x1: number; y1: number; x2: number; y2: number }[] {
  return objects(mol, style, sel).map(({ x1, y1, x2, y2 }) => ({ x1, y1, x2, y2 }));
}

export function selectionBox(mol: Molecule, style: DrawingStyle, sel: ObjectSelection): { x1: number; y1: number; x2: number; y2: number } | null {
  const objs = objects(mol, style, sel);
  if (!objs.length) return null;
  return {
    x1: Math.min(...objs.map((o) => o.x1)),
    y1: Math.min(...objs.map((o) => o.y1)),
    x2: Math.max(...objs.map((o) => o.x2)),
    y2: Math.max(...objs.map((o) => o.y2)),
  };
}

/** Median length of the bonds among `atoms` (model units; 1 = the style's bond length), or null without bonds. Metal bonds are left out (templates draw them longer). */
function medianBond(mol: Molecule, atoms: Set<number>): number | null {
  const l = [...mol.bonds.values()]
    .filter((b) => atoms.has(b.a) && atoms.has(b.b) && b.kind === 'covalent')
    .map((b) => Math.hypot(mol.atom(b.a).x - mol.atom(b.b).x, mol.atom(b.a).y - mol.atom(b.b).y))
    .sort((x, y) => x - y);
  return l.length ? l[l.length >> 1] : null;
}

/**
 * Back to the journal style's size (Leon 2026-12-13): the selected structures (or all) are
 * scaled so that their bonds have the style's bond length again. When all structures share one
 * size, the whole selection (arrows, texts, shapes too) scales with them about its middle, so a
 * scheme keeps its proportions; structures of different sizes are each set back about their own
 * middle. Returns the number of structures changed.
 */
export function resetScale(mol: Molecule, style: DrawingStyle, sel: ObjectSelection | null): number {
  const atoms = sel === null ? [...mol.atoms.keys()] : [...sel.atoms].filter((id) => mol.atoms.has(id));
  // Only the selected atoms of each structure: a partly selected structure keeps the rest.
  const chosen = new Set(atoms);
  const parts = structuresOf(mol, atoms).map((comp) => comp.filter((id) => chosen.has(id)));
  const sized = parts.map((ids) => ({ ids, m: medianBond(mol, new Set(ids)) })).filter((c): c is { ids: number[]; m: number } => c.m !== null);
  const comps = sized.filter((c) => Math.abs(c.m - 1) > 1e-3);
  if (!comps.length) return 0;
  const ms = comps.map((c) => c.m);
  const same = Math.max(...ms) / Math.min(...ms) < 1.02 && comps.length === sized.length;
  if (same) {
    scaleObjects(mol, style, sel, 1 / ms[0]);
    return comps.length;
  }
  for (const c of comps) scaleObjects(mol, style, { atoms: c.ids, arrows: [], texts: [], shapes: [] }, 1 / c.m);
  return comps.length;
}
