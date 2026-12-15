/** Editor: Arrange window commands (align, distribute, mirror, scale, compound numbers, groups). */
import type { Point } from '../model/molecule';
import { addNumbers, structuresOf } from './numbers';
import { arrangeScheme } from './arrange';
import { listGroups, selectGroup as selectGroupOf, type SelectionSets } from './groups';
import { alignObjects, distributeObjects, mirrorObjects, objectBoxes, resetScale as resetScaleOf, scaleObjects, selectionBox as selectionBoxOf, SCALE_MAX, SCALE_MIN, type AlignMode, type ObjectSelection } from './align';
import { curveGeometry } from '../render/curves';
import type { Editor } from './editor';

/**
 * Compound numbers that move with a group of moved atoms (anchored to one of them), leaving
 * out those already moved as text. A single atom (a label being placed) moves alone.
 */
export function numbersOf(this: Editor, atoms: number[], texts: number[] = []): number[] {
  if (atoms.length < 2) return [];
  const set = new Set(atoms);
  const skip = new Set(texts);
  return [...this.mol.texts.values()].filter((t) => t.kind === 'number' && t.anchor !== undefined && set.has(t.anchor) && !skip.has(t.id)).map((t) => t.id);
}

/**
 * Puts a bold compound number under each selected structure (or every structure when nothing
 * is selected) that has none yet; numbers run consecutively in reading order.
 */
export function addCompoundNumbers(this: Editor): void {
  const sel = [...this.selection].filter((id) => this.mol.atoms.has(id));
  const added = addNumbers(this.mol, this.style, sel.length ? sel : undefined);
  if (!added.length) {
    this.cb.onStatus?.(this.mol.atoms.size ? 'Every structure already has a number · right-click a number to change it' : 'Draw a structure first');
    return;
  }
  this.commit();
  this.cb.onStatus?.(`${added.length} compound number${added.length === 1 ? '' : 's'} added · they renumber themselves in reading order; type your own (3a) in a number's menu`);
}

/**
 * Lines up the selected parts of a scheme (or the whole drawing): structures, horizontal
 * arrows and "+" signs of a row on one centre line with even gaps.
 */
export function arrange(this: Editor): void {
  const atoms = [...this.selection].filter((id) => this.mol.atoms.has(id));
  // Selected atoms that are only part of their structure are reference atoms: that part goes
  // on the row's centre line. With nothing else selected the whole drawing is arranged.
  const ref = new Set(atoms);
  const whole = structuresOf(this.mol, atoms).some((comp) => comp.every((id) => ref.has(id)));
  const any = whole || this.arrowSelection.size || this.textSelection.size;
  const rows = any
    ? arrangeScheme(this.mol, this.style, atoms, this.arrowSelection, this.textSelection, ref)
    : arrangeScheme(this.mol, this.style, null, null, null, ref);
  if (!rows) {
    this.cb.onStatus?.('Nothing to arrange · a row needs at least two parts (structures, arrows, + signs)');
    return;
  }
  this.commit();
  this.cb.onStatus?.(`Scheme arranged (${rows} row${rows === 1 ? '' : 's'}) · Ctrl+Z undoes it`);
}

export function objectSelection(this: Editor): ObjectSelection {
  return {
    atoms: [...this.selection].filter((id) => this.mol.atoms.has(id)),
    arrows: this.arrowSelection,
    texts: this.textSelection,
    shapes: this.shapeSelection,
    curves: this.curveSelection,
  };
}

/** Aligns the selected objects (structures, arrows, texts, shapes) on a common edge or middle. */
export function align(this: Editor, mode: AlignMode): void {
  const n = alignObjects(this.mol, this.style, this.objectSelection(), mode);
  if (!n) {
    this.cb.onStatus?.('Align: select at least two objects (structures, arrows, texts, shapes); selected atoms of a structure are its reference');
    return;
  }
  this.commit();
  this.cb.onStatus?.(`${n} objects aligned · Ctrl+Z undoes it`);
}

/**
 * Scales the selection (or everything) by `factor` about its middle. Structures may be scaled
 * too (Leon 2026-12-13); their bonds then differ from the style's bond length, which the
 * status line says.
 */
export function scale(this: Editor, factor: number): void {
  if (!Number.isFinite(factor) || factor <= 0 || Math.abs(factor - 1) < 1e-6) return;
  const r = scaleObjects(this.mol, this.style, this.anySelected() ? this.objectSelection() : null, factor);
  if (!r.objects) {
    this.cb.onStatus?.('Scale: nothing to scale · draw or select something first');
    return;
  }
  this.commit();
  this.scaleStatus(Math.max(SCALE_MIN, Math.min(SCALE_MAX, factor)));
}

/** Back to the journal style's size: the selected structures (or all) get the style's bond length again. */
export function resetScale(this: Editor): void {
  const n = resetScaleOf(this.mol, this.style, this.anySelected() ? this.objectSelection() : null);
  if (!n) {
    this.cb.onStatus?.(`Journal size: the ${this.anySelected() ? 'selected structures already have' : 'structures already have'} the ${this.style.name} bond length`);
    return;
  }
  this.commit();
  this.cb.onStatus?.(`${n} structure${n === 1 ? '' : 's'} back to the ${this.style.name} bond length · Ctrl+Z undoes it`);
}

/** The groups of the drawing (for the Arrange window), in order of creation. */
export function groupList(this: Editor): { id: number; objects: number }[] {
  return listGroups(this.mol);
}

/** Closes the opened group (its members are selected together again). */
export function closeGroup(this: Editor): void {
  this.openGroup = null;
  this.renderOverlay();
}

/** Marks the objects of group `id` lightly (pointer over its button), or nothing (null). */
export function previewGroup(this: Editor, id: number | null): void {
  this.groupPreview = [];
  if (id !== null) {
    const sets: SelectionSets = { atoms: new Set(), texts: new Set(), arrows: new Set(), shapes: new Set(), curves: new Set() };
    selectGroupOf(this.mol, sets, id);
    this.groupPreview = objectBoxes(this.mol, this.style, { atoms: [...sets.atoms], arrows: sets.arrows, texts: sets.texts, shapes: sets.shapes, curves: sets.curves });
    // Curved arrows: a box round their end points.
    for (const cid of sets.curves) {
      const c = this.mol.curves.get(cid);
      const g = c ? curveGeometry(this.mol, c, this.style) : null;
      const pts = g ? [g.p0, g.c1, g.c2, g.p3] : [];
      if (pts.length) this.groupPreview.push({ x1: Math.min(...pts.map((q) => q.x)), y1: Math.min(...pts.map((q) => q.y)), x2: Math.max(...pts.map((q) => q.x)), y2: Math.max(...pts.map((q) => q.y)) });
    }
  }
  this.renderOverlay();
}

/** Selects group `id` (Select tool keeps it; drag to move, Del deletes). */
export function selectGroup(this: Editor, id: number): void {
  this.openGroup = null;
  selectGroupOf(this.mol, this.selectionSets(), id);
  this.renderOverlay();
  this.emitChange();
  this.cb.onStatus?.(this.describeSelection());
}

export function scaleStatus(this: Editor, f: number): void {
  const pc = Math.round(f * 100);
  const bonds = [...this.mol.bonds.values()].some((b) => this.selection.has(b.a) || this.selection.has(b.b)) || !this.anySelected();
  this.cb.onStatus?.(
    bonds && this.mol.bonds.size
      ? `Scaled to ${pc} % · the bonds now differ from the ${this.style.name} bond length (journal style); Clean gives standard lengths again`
      : `Scaled to ${pc} % · Ctrl+Z undoes it`,
  );
}

/** Box (model units) around the selection, or null when nothing is selected. */
export function selectionBox(this: Editor): { x1: number; y1: number; x2: number; y2: number } | null {
  if (!this.anySelected()) return null;
  return selectionBoxOf(this.mol, this.style, this.objectSelection());
}

/** Where the scale handle is: outside the lower right corner of the selection (select tools, two or more atoms or any object). */
export function scaleHandle(this: Editor): Point | null {
  if (this.tool !== 'select' && this.tool !== 'lasso') return null;
  if (this.gesture && this.gesture.mode !== 'scale') return null;
  const n = this.selection.size + this.textSelection.size + this.arrowSelection.size + this.shapeSelection.size;
  if (n < 2 && !this.arrowSelection.size && !this.shapeSelection.size) return null;
  const b = this.selectionBox();
  if (!b) return null;
  const pad = 0.25;
  return { x: b.x2 + pad, y: b.y2 + pad };
}

/** Spaces three or more selected objects evenly, horizontally or vertically. */
export function distribute(this: Editor, axis: 'x' | 'y'): void {
  const n = distributeObjects(this.mol, this.style, this.objectSelection(), axis);
  if (!n) {
    this.cb.onStatus?.('Distribute: select at least three objects');
    return;
  }
  this.commit();
  this.cb.onStatus?.(`${n} objects spaced evenly · Ctrl+Z undoes it`);
}

/** Mirrors the selection (only the selected atoms of a structure) or the whole drawing: a true mirror image. */
export function mirror(this: Editor, axis: 'x' | 'y'): void {
  const any = this.anySelected();
  const stereo = [...this.mol.bonds.values()].some((b) => b.stereo === 'wedge' || b.stereo === 'hash');
  if (!mirrorObjects(this.mol, this.style, any ? this.objectSelection() : null, axis)) return;
  this.commit();
  this.cb.onStatus?.(
    `Mirrored ${axis === 'x' ? 'left ↔ right' : 'top ↔ bottom'}${stereo ? ' · mirror image: stereocentres (R/S) and front/back are inverted' : ''} · Ctrl+Z undoes it`,
  );
}
