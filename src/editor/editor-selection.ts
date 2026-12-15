/** Editor: selections, groups and stacking order. */
import { dist, type Point } from '../model/molecule';
import { arrowLine } from '../render/arrows';
import { structuresOf } from './numbers';
import { expandToGroups, groupSelection, restack as restackOf, restackStep as restackStepOf, selectedGroups, ungroupSelection, type SelectionSets } from './groups';
import { bezierAt, curveGeometry } from '../render/curves';
import { type Hover, type Gesture, pointInPolygon } from './editor-shared';
import type { Editor } from './editor';

/** Selects the atoms inside the rectangle (select tool) or the lasso path. */
export function finishSelection(this: Editor, pts: Point[], add: boolean): void {
  if (!add) this.clearSelections();
  const length = pts.reduce((s, q, i) => (i ? s + dist(pts[i - 1], q) : 0), 0);
  if (length >= 0.15) {
    const inside =
      this.tool === 'lasso'
        ? (q: Point) => pointInPolygon(q, pts)
        : (q: Point) => {
            const [a, b] = [pts[0], pts[pts.length - 1]];
            return q.x >= Math.min(a.x, b.x) && q.x <= Math.max(a.x, b.x) && q.y >= Math.min(a.y, b.y) && q.y <= Math.max(a.y, b.y);
          };
    for (const a of this.mol.atoms.values()) if (inside(a)) this.selection.add(a.id);
    for (const t of this.mol.texts.values()) {
      const ex = this.textExtent(t);
      if (inside({ x: (ex.x1 + ex.x2) / 2, y: (ex.y1 + ex.y2) / 2 })) this.textSelection.add(t.id);
    }
    // An arrow is selected when its middle (on the drawn line) lies inside.
    for (const ar of this.mol.arrows.values()) {
      const mid = ar.via?.length ? arrowLine(ar, 1).pts[Math.floor(arrowLine(ar, 1).pts.length / 2)] : { x: (ar.x1 + ar.x2) / 2, y: (ar.y1 + ar.y2) / 2 };
      if (inside(mid)) this.arrowSelection.add(ar.id);
    }
    for (const c of this.mol.curves.values()) {
      const g = curveGeometry(this.mol, c);
      if (g && inside(bezierAt(g, 0.5))) this.curveSelection.add(c.id);
    }
    // A shape is selected when it lies wholly inside (a frame around the selection is not).
    for (const sh of this.mol.shapes.values()) if (inside({ x: sh.x1, y: sh.y1 }) && inside({ x: sh.x2, y: sh.y2 })) this.shapeSelection.add(sh.id);
    expandToGroups(this.mol, this.selectionSets(), this.openGroup);
  }
  this.renderOverlay();
  this.emitChange();
  this.cb.onStatus?.(this.describeSelection());
}

/** Status line text for the selection: how many of each kind. */
export function describeSelection(this: Editor): string {
  const parts: string[] = [];
  const count = (n: number, one: string, many: string) => n && parts.push(`${n} ${n === 1 ? one : many}`);
  count(this.selection.size, 'atom', 'atoms');
  count([...this.arrowSelection].length, 'arrow', 'arrows');
  count(this.curveSelection.size, 'curved arrow', 'curved arrows');
  count([...this.textSelection].length, 'text', 'texts');
  count(this.shapeSelection.size, 'shape', 'shapes');
  return parts.length ? `${parts.join(', ')} selected · drag to move, Del to delete, Esc to clear` : '';
}

/** Is anything selected (atoms, texts, arrows, curved arrows, shapes)? */
export function anySelected(this: Editor): boolean {
  return !!(this.selection.size || this.textSelection.size || this.arrowSelection.size || this.shapeSelection.size || this.curveSelection.size);
}

export function clearSelections(this: Editor): void {
  this.selection.clear();
  this.textSelection.clear();
  this.arrowSelection.clear();
  this.shapeSelection.clear();
  this.curveSelection.clear();
}

/** The selection set an object (not an atom or bond) belongs to, if it can be selected. */
export function objectSet(this: Editor, h: Hover): Set<number> | null {
  if (h?.type === 'text') return this.textSelection;
  if (h?.type === 'arrow' && h.part === 'body') return this.arrowSelection;
  if (h?.type === 'shape' && h.part === 'body') return this.shapeSelection;
  if (h?.type === 'curve' && h.part === 'body') return this.curveSelection;
  return null;
}

/** The selection as sets by kind (for groups). */
export function selectionSets(this: Editor): SelectionSets {
  return { atoms: this.selection, texts: this.textSelection, arrows: this.arrowSelection, shapes: this.shapeSelection, curves: this.curveSelection };
}

/** Grouped objects are selected together: adds the other members of selected groups. */
export function selectGroups(this: Editor): void {
  if (expandToGroups(this.mol, this.selectionSets(), this.openGroup)) this.renderOverlay();
}

/** The group of the object under the pointer (a bond: that of its first atom). */
export function groupAt(this: Editor, h: Hover): number | undefined {
  if (!h) return undefined;
  if (h.type === 'atom') return this.mol.atoms.get(h.id)?.group;
  if (h.type === 'bond') {
    const b = this.mol.bonds.get(h.id);
    return b ? this.mol.atoms.get(b.a)?.group : undefined;
  }
  if (h.type === 'text') return this.mol.texts.get(h.id)?.group;
  if (h.type === 'arrow') return this.mol.arrows.get(h.id)?.group;
  if (h.type === 'shape') return this.mol.shapes.get(h.id)?.group;
  if (h.type === 'curve') return this.mol.curves.get(h.id)?.group;
  return undefined;
}

/** A double click on a member of a selected, closed group opens it; true when it did. */
export function openGroupAt(this: Editor, h: Hover): boolean {
  const g = this.groupAt(h);
  if (g === undefined || g === this.openGroup || !selectedGroups(this.mol, this.selectionSets()).has(g)) return false;
  this.openGroup = g;
  this.clearSelections();
  return true;
}

/** Groups the selection (Ctrl+G): it is then selected and moved as one. */
export function group(this: Editor): void {
  const n = this.objectCount();
  const id = groupSelection(this.mol, this.selectionSets(), n);
  if (id === null) {
    this.cb.onStatus?.('Group: select two or more objects (structures, arrows, texts, shapes) first');
    return;
  }
  this.commit();
  this.cb.onStatus?.(`${n} objects grouped · a click selects the whole group · Ctrl+Shift+G ungroups`);
}

/** Dissolves the groups of the selection (Ctrl+Shift+G). */
export function ungroup(this: Editor): void {
  const n = ungroupSelection(this.mol, this.selectionSets());
  if (!n) {
    this.cb.onStatus?.('Ungroup: the selection holds no group');
    return;
  }
  this.commit();
  this.cb.onStatus?.(`${n} group${n === 1 ? '' : 's'} dissolved`);
}

/** Order buttons of an object's menu: the object (with its selection) moves in the stack. */
export function bindOrderRow(this: Editor, kind: 'text' | 'shape' | 'curve' | 'arrow', id: number): void {
  const set = { text: this.textSelection, shape: this.shapeSelection, curve: this.curveSelection, arrow: this.arrowSelection }[kind];
  this.menu.querySelectorAll<HTMLButtonElement>('[data-order]').forEach((b) =>
    b.addEventListener('click', () => {
      if (!set.has(id)) {
        this.clearSelections();
        set.add(id);
      }
      const v = Number(b.dataset.order);
      if (Math.abs(v) === 2) this.restack(v > 0 ? 1 : -1);
      else this.restackStep(v as 1 | -1);
      this.renderOverlay();
    }),
  );
}

/** One level forward (+1) or back (−1) for the selected objects (or the structures). */
export function restackStep(this: Editor, dir: 1 | -1): void {
  const n = restackStepOf(this.mol, this.objectSelection(), dir);
  if (!n) {
    this.cb.onStatus?.(this.anySelected() ? `Already ${dir > 0 ? 'in front' : 'at the back'}` : `${dir > 0 ? 'Forward' : 'Backward'}: select a text, arrow, shape or structure first`);
    return;
  }
  this.commit();
  this.cb.onStatus?.(dir > 0 ? 'One level forward · Ctrl+Z undoes it' : 'One level back · Ctrl+Z undoes it');
}

/** Bring to front (+1) or send to back (−1) the selected objects. */
export function restack(this: Editor, dir: 1 | -1): void {
  const n = restackOf(this.mol, this.objectSelection(), dir);
  if (!n) {
    this.cb.onStatus?.(`${dir > 0 ? 'Bring to front' : 'Send to back'}: select a text, arrow, shape or structure first`);
    return;
  }
  this.commit();
  this.cb.onStatus?.(dir > 0 ? 'Brought to the front · Ctrl+Z undoes it' : 'Sent to the back · Ctrl+Z undoes it');
}

/** Number of selected objects: each structure (touched by the selection) counts once. */
export function objectCount(this: Editor): number {
  const atoms = [...this.selection].filter((id) => this.mol.atoms.has(id));
  return structuresOf(this.mol, atoms).length + this.textSelection.size + this.arrowSelection.size + this.shapeSelection.size + this.curveSelection.size;
}

/** Drag of the whole selection from p (all kinds of objects). */
export function selectionDrag(this: Editor, p: Point): Gesture {
  this.selectGroups();
  return { mode: 'drag', atoms: [...this.selection], brackets: this.bracketsOfSelection(), texts: [...this.textSelection], arrows: [...this.arrowSelection], shapes: [...this.shapeSelection], curves: [...this.curveSelection], start: p, last: p, moved: false };
}

export function selectAll(this: Editor): void {
  this.curveSelection = new Set(this.mol.curves.keys());
  this.selection = new Set(this.mol.atoms.keys());
  this.textSelection = new Set(this.mol.texts.keys());
  this.arrowSelection = new Set(this.mol.arrows.keys());
  this.shapeSelection = new Set(this.mol.shapes.keys());
  this.renderOverlay();
  this.emitChange();
}

export function clearSelection(this: Editor): void {
  if (!this.anySelected()) return;
  this.clearSelections();
  this.renderOverlay();
  this.emitChange();
}
