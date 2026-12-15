import type { Molecule, Stacked } from '../model/molecule';
import { stackables } from '../model/stacking';
import type { ObjectSelection } from './align';

/**
 * Groups (Ctrl+G) and stacking order (Bring to front / Send to back) of a figure. Members of a
 * group are selected and moved together. Structures always sit on one layer (order 0); texts,
 * arrows, curved arrows and shapes can lie under or over them.
 */

/** Everything selected, by kind (mutable sets, as the editor keeps them). */
export interface SelectionSets {
  atoms: Set<number>;
  texts: Set<number>;
  arrows: Set<number>;
  shapes: Set<number>;
  curves: Set<number>;
}

type Kind = keyof SelectionSets;

function members(mol: Molecule): [Kind, Map<number, Stacked>][] {
  return [
    ['atoms', mol.atoms],
    ['texts', mol.texts],
    ['arrows', mol.arrows],
    ['shapes', mol.shapes],
    ['curves', mol.curves],
  ];
}

/** The groups that some selected object belongs to. */
export function selectedGroups(mol: Molecule, sel: SelectionSets): Set<number> {
  const out = new Set<number>();
  for (const [kind, map] of members(mol)) for (const id of sel[kind]) {
    const g = map.get(id)?.group;
    if (g !== undefined) out.add(g);
  }
  return out;
}

/** Adds every member of the selected objects' groups to the selection. Returns true if it grew. */
export function expandToGroups(mol: Molecule, sel: SelectionSets, open: number | null = null): boolean {
  const groups = selectedGroups(mol, sel);
  // An opened group (double click into it) lets its members be selected one by one.
  if (open !== null) groups.delete(open);
  if (!groups.size) return false;
  let grew = false;
  for (const [kind, map] of members(mol)) for (const o of map.values()) {
    const id = (o as unknown as { id: number }).id;
    if (o.group !== undefined && groups.has(o.group) && !sel[kind].has(id)) {
      sel[kind].add(id);
      grew = true;
    }
  }
  return grew;
}

/** Removes a whole group from the selection (Shift+click on a member). */
export function dropGroup(mol: Molecule, sel: SelectionSets, group: number): void {
  for (const [kind, map] of members(mol)) for (const id of [...sel[kind]]) if (map.get(id)?.group === group) sel[kind].delete(id);
}

/**
 * Makes the selection one group (an earlier group of a member is dissolved into it). Needs two
 * or more objects (a structure counts as one). Returns the group id, or null.
 */
export function groupSelection(mol: Molecule, sel: SelectionSets, objects: number): number | null {
  if (objects < 2) return null;
  const old = selectedGroups(mol, sel);
  const id = mol.newId();
  for (const [kind, map] of members(mol)) for (const o of map.values()) {
    const oid = (o as unknown as { id: number }).id;
    if (sel[kind].has(oid)) o.group = id;
    else if (o.group !== undefined && old.has(o.group)) delete o.group;
  }
  return id;
}

/** Dissolves the groups of the selection. Returns how many groups were dissolved. */
export function ungroupSelection(mol: Molecule, sel: SelectionSets): number {
  const groups = selectedGroups(mol, sel);
  for (const [, map] of members(mol)) for (const o of map.values()) if (o.group !== undefined && groups.has(o.group)) delete o.group;
  return groups.size;
}

/**
 * Bring to front (+1) or send to back (−1): the selected texts, arrows, shapes and curved arrows
 * go over (under) everything else, structures included. Selected atoms alone: everything else
 * that is not selected goes the other way, so the structure comes to the front (back).
 * Returns the number of objects moved.
 */
export function restack(mol: Molecule, sel: ObjectSelection, dir: 1 | -1): number {
  const chosen = new Set<Stacked>();
  for (const id of sel.texts) if (mol.texts.has(id)) chosen.add(mol.texts.get(id)!);
  for (const id of sel.arrows) if (mol.arrows.has(id)) chosen.add(mol.arrows.get(id)!);
  for (const id of sel.shapes) if (mol.shapes.has(id)) chosen.add(mol.shapes.get(id)!);
  for (const id of sel.curves ?? []) if (mol.curves.has(id)) chosen.add(mol.curves.get(id)!);
  const all = stackables(mol);
  if (!chosen.size) {
    if (!sel.atoms.length) return 0;
    // Only structures selected: the other objects go behind (or in front of) them.
    let n = 0;
    for (const x of all) {
      if (dir > 0 && x.order >= 0) {
        x.o.order = -1;
        n++;
      } else if (dir < 0 && x.order < 0) {
        x.o.order = 1;
        n++;
      }
    }
    return Math.max(n, 1);
  }
  const rest = all.filter((x) => !chosen.has(x.o)).map((x) => x.order);
  const edge = dir > 0 ? Math.max(0, ...rest) + 1 : Math.min(-1, ...rest) - 1;
  // Keep the chosen objects' order among themselves.
  const picked = all.filter((x) => chosen.has(x.o)).sort((p, q) => p.order - q.order);
  picked.forEach((x, i) => (x.o.order = dir > 0 ? edge + i : edge - (picked.length - 1 - i)));
  return picked.length;
}

/**
 * One level forward (+1) or back (−1): each selected object swaps places with the next object
 * above (below) it that is not selected. The structures form one fixed level between the objects
 * under them (order < 0) and over them; selected atoms alone move that level. Orders are then
 * renumbered (−n…−1 under, 1…m over the structures). Returns the number of objects moved.
 */
export function restackStep(mol: Molecule, sel: ObjectSelection, dir: 1 | -1): number {
  const chosen = new Set<Stacked>();
  for (const id of sel.texts) if (mol.texts.has(id)) chosen.add(mol.texts.get(id)!);
  for (const id of sel.arrows) if (mol.arrows.has(id)) chosen.add(mol.arrows.get(id)!);
  for (const id of sel.shapes) if (mol.shapes.has(id)) chosen.add(mol.shapes.get(id)!);
  for (const id of sel.curves ?? []) if (mol.curves.has(id)) chosen.add(mol.curves.get(id)!);
  const structures = !chosen.size && sel.atoms.some((id) => mol.atoms.has(id));
  if (!chosen.size && !structures) return 0;
  type Item = { o: Stacked | null; order: number; i: number };
  const items: Item[] = stackables(mol).map((x, i) => ({ o: x.o, order: x.order, i }));
  // The structures: a fixed level just under order 0.
  items.push({ o: null, order: -0.5, i: -1 });
  items.sort((p, q) => p.order - q.order || p.i - q.i);
  const picked = (x: Item) => (x.o === null ? structures : chosen.has(x.o));
  let moved = 0;
  const idx = items.map((_, k) => k);
  const order = dir > 0 ? idx.reverse() : idx;
  for (const k of order) {
    if (!picked(items[k])) continue;
    const j = k + dir;
    if (j < 0 || j >= items.length || picked(items[j])) continue;
    [items[k], items[j]] = [items[j], items[k]];
    moved++;
  }
  if (!moved) return 0;
  const at = items.findIndex((x) => x.o === null);
  items.forEach((x, k) => {
    if (x.o) x.o.order = k - at;
  });
  return moved;
}

/** The groups of a drawing in order of creation, with the number of objects (a structure counts once). */
export function listGroups(mol: Molecule): { id: number; objects: number }[] {
  const count = new Map<number, Set<string>>();
  const add = (g: number | undefined, key: string) => {
    if (g === undefined) return;
    if (!count.has(g)) count.set(g, new Set());
    count.get(g)!.add(key);
  };
  // Atoms: one entry per connected structure (its smallest atom id reached through bonds).
  const root = new Map<number, number>();
  const find = (x: number): number => {
    while (root.get(x) !== undefined && root.get(x) !== x) x = root.get(x)!;
    return x;
  };
  for (const id of mol.atoms.keys()) root.set(id, id);
  for (const b of mol.bonds.values()) {
    const [p, q] = [find(b.a), find(b.b)];
    if (p !== q) root.set(Math.max(p, q), Math.min(p, q));
  }
  for (const h of mol.haptics.values()) for (const x of h.atoms) {
    const [p, q] = [find(h.metal), find(x)];
    if (p !== q) root.set(Math.max(p, q), Math.min(p, q));
  }
  for (const a of mol.atoms.values()) add(a.group, `s${find(a.id)}`);
  for (const t of mol.texts.values()) add(t.group, `t${t.id}`);
  for (const a of mol.arrows.values()) add(a.group, `a${a.id}`);
  for (const s of mol.shapes.values()) add(s.group, `h${s.id}`);
  for (const c of mol.curves.values()) add(c.group, `c${c.id}`);
  return [...count.entries()].sort((p, q) => p[0] - q[0]).map(([id, keys]) => ({ id, objects: keys.size }));
}

/** Selects exactly the members of group `id`. */
export function selectGroup(mol: Molecule, sel: SelectionSets, id: number): void {
  for (const [kind, map] of members(mol)) {
    sel[kind].clear();
    for (const o of map.values()) if (o.group === id) sel[kind].add((o as unknown as { id: number }).id);
  }
}
