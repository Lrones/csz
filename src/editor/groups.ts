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
export function expandToGroups(mol: Molecule, sel: SelectionSets): boolean {
  const groups = selectedGroups(mol, sel);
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

