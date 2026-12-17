import type { StructureKeys } from './rdkit';

/**
 * Duplicates and tautomers among the structures of a drawing (and the user's own templates).
 * Relations, strongest first:
 * - identical: same canonical isomeric SMILES;
 * - stereoisomers: same constitution, different (or missing) stereo;
 * - tautomers: same standard InChI (heteroatom tautomers such as 2-pyridone / 2-hydroxypyridine)
 *   or same InChI with keto-enol and 1,5-tautomerism (InChI options -KET -15T);
 * - skeleton: same formula and heavy-atom skeleton, only hydrogens and multiple bonds placed
 *   differently (simple keto/enol pairs that InChI does not merge, but also double-bond isomers).
 */
export type Relation = 'identical' | 'stereoisomers' | 'tautomers' | 'skeleton';

export interface Item {
  formula: string;
  keys: StructureKeys;
}

export interface RelationGroup {
  relation: Relation;
  /** Indices into the item list, ascending. */
  members: number[];
}

export function relationOf(a: Item, b: Item): Relation | null {
  if (a.keys.smiles && a.keys.smiles === b.keys.smiles) return 'identical';
  if (a.keys.flat && a.keys.flat === b.keys.flat) return 'stereoisomers';
  if ((a.keys.inchi && a.keys.inchi === b.keys.inchi) || (a.keys.inchiTaut && a.keys.inchiTaut === b.keys.inchiTaut)) return 'tautomers';
  if (a.formula === b.formula && a.keys.skeleton && a.keys.skeleton === b.keys.skeleton) return 'skeleton';
  return null;
}

const ORDER: Relation[] = ['identical', 'stereoisomers', 'tautomers', 'skeleton'];

/**
 * Groups of related items. Identical items form one group each; the weaker relations join
 * those groups (a member stands for its identical copies), so every pair is reported once, under
 * its strongest relation.
 */
export function findRelations(items: readonly Item[]): RelationGroup[] {
  const n = items.length;
  const parent = items.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const out: RelationGroup[] = [];
  // Identical classes first.
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (relationOf(items[i], items[j]) === 'identical') parent[find(j)] = find(i);
  const classes = new Map<number, number[]>();
  for (let i = 0; i < n; i++) classes.set(find(i), [...(classes.get(find(i)) ?? []), i]);
  for (const m of classes.values()) if (m.length > 1) out.push({ relation: 'identical', members: m });
  const reps = [...classes.keys()];
  // Weaker relations between classes: each level joins only classes not joined by a stronger one.
  const joined = new Set<string>();
  for (const rel of ORDER.slice(1)) {
    const p = new Map(reps.map((r) => [r, r]));
    const f = (r: number): number => (p.get(r) === r ? r : f(p.get(r)!));
    for (let x = 0; x < reps.length; x++)
      for (let y = x + 1; y < reps.length; y++) {
        const key = `${reps[x]}|${reps[y]}`;
        if (joined.has(key)) continue;
        if (relationOf(items[reps[x]], items[reps[y]]) === rel) {
          joined.add(key);
          p.set(f(reps[y]), f(reps[x]));
        }
      }
    const groups = new Map<number, number[]>();
    for (const r of reps) groups.set(f(r), [...(groups.get(f(r)) ?? []), r]);
    for (const g of groups.values()) if (g.length > 1) out.push({ relation: rel, members: g.flatMap((r) => classes.get(r)!).sort((a, b) => a - b) });
  }
  return out;
}

export const RELATION_TEXT: Record<Relation, string> = {
  identical: 'Identical',
  stereoisomers: 'Stereoisomers',
  tautomers: 'Tautomers',
  skeleton: 'Same skeleton (tautomers or double-bond isomers)',
};
