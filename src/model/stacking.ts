import type { Molecule, Stacked } from './molecule';

/** Stacking order of the objects of a figure (see Stacked in molecule.ts). */

/** Default stacking order of a kind: shapes under the structures, the rest over them. */
export const defaultOrder = (kind: 'text' | 'arrow' | 'shape' | 'curve'): number => (kind === 'shape' ? -1 : 1);

/** The objects that can be stacked, with their effective order. */
export function stackables(mol: Molecule): { o: Stacked; order: number; kind: 'text' | 'arrow' | 'shape' | 'curve' }[] {
  return [
    ...[...mol.shapes.values()].map((o) => ({ o, kind: 'shape' as const })),
    ...[...mol.texts.values()].map((o) => ({ o, kind: 'text' as const })),
    ...[...mol.arrows.values()].map((o) => ({ o, kind: 'arrow' as const })),
    ...[...mol.curves.values()].map((o) => ({ o, kind: 'curve' as const })),
  ].map((x) => ({ ...x, order: x.o.order ?? defaultOrder(x.kind) }));
}

/** Texts, arrows, shapes and curved arrows in drawing order: under (order < 0) and over the structures. */
export function stackedLayers<T>(mol: Molecule, svgOf: (kind: 'text' | 'arrow' | 'shape' | 'curve', o: Stacked) => T): { under: T[]; over: T[] } {
  const all = stackables(mol).map((x, i) => ({ ...x, i }));
  all.sort((p, q) => p.order - q.order || p.i - q.i);
  return {
    under: all.filter((x) => x.order < 0).map((x) => svgOf(x.kind, x.o)),
    over: all.filter((x) => x.order >= 0).map((x) => svgOf(x.kind, x.o)),
  };
}
