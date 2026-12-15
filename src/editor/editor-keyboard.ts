/** Editor: keyboard shortcuts and moving the selection by arrow keys. */
import { snapToBondGrid, swingOnBondGrid } from './nudge';
import { ABBREVIATIONS } from '../model/abbreviations';
import { isElementSymbol } from '../model/elements';
import { moveArrow, type BondOrder, type Point } from '../model/molecule';
import { applyBondTool } from './sketch';
import type { Editor } from './editor';

/**
 * Arrow keys move the selection by a twentieth of a bond length. A single selected atom with
 * shift swings around its bond to the next angle-grid direction (the bond snaps); a larger
 * selection with shift moves ten times as far.
 */
export function nudge(this: Editor, dir: Point, shift: boolean): void {
  const atoms = [...this.selection].filter((id) => this.mol.atoms.has(id));
  const STEP = 0.05;
  if (shift && atoms.length === 1 && !this.textSelection.size && !this.arrowSelection.size && this.mol.neighbors(atoms[0]).length) {
    const a = this.mol.atom(atoms[0]);
    const q =
      swingOnBondGrid(this.mol, a.id, dir, this.style.snapAngle) ??
      snapToBondGrid(this.mol, a.id, { x: a.x + dir.x * STEP * 2, y: a.y + dir.y * STEP * 2 }, this.style.snapAngle);
    [a.x, a.y] = [q.x, q.y];
    this.commit();
    return;
  }
  const k = shift ? STEP * 10 : STEP;
  const [dx, dy] = [dir.x * k, dir.y * k];
  for (const id of atoms) {
    const a = this.mol.atom(id);
    a.x += dx;
    a.y += dy;
  }
  for (const id of this.bracketsOfSelection()) {
    const br = this.mol.brackets.get(id)!;
    [br.x1, br.x2, br.y1, br.y2] = [br.x1 + dx, br.x2 + dx, br.y1 + dy, br.y2 + dy];
  }
  for (const id of [...this.textSelection, ...this.numbersOf(atoms, [...this.textSelection])]) {
    const t = this.mol.texts.get(id);
    if (t) [t.x, t.y] = [t.x + dx, t.y + dy];
  }
  for (const id of this.arrowSelection) {
    const ar = this.mol.arrows.get(id);
    if (ar) moveArrow(ar, dx, dy);
  }
  for (const id of this.shapeSelection) {
    const sh = this.mol.shapes.get(id);
    if (sh) [sh.x1, sh.x2, sh.y1, sh.y2] = [sh.x1 + dx, sh.x2 + dx, sh.y1 + dy, sh.y2 + dy];
  }
  for (const id of this.curveSelection) {
    const c = this.mol.curves.get(id);
    if (c) for (const end of [c.from, c.to]) if ('x' in end) [end.x, end.y] = [end.x + dx, end.y + dy];
  }
  this.commit();
}

export function onKey(this: Editor, e: KeyboardEvent): void {
  const target = e.target as HTMLElement;
  if (target.closest('input, select, textarea')) return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod) {
    const k = e.key.toLowerCase();
    // Copy, cut and paste go through the browser's clipboard events (see main.ts), so the
    // structure also reaches other programs and comes in from them.
    if (k === 'c' || k === 'x' || k === 'v') return;
    if (k === 'a') this.selectAll();
    else if (k === 'g' && e.shiftKey) this.ungroup();
    else if (k === 'g') this.group();
    else if (e.key === ']' || e.key === '}') this.restack(1);
    else if (e.key === '[' || e.key === '{') this.restack(-1);
    else if (k === 'z' && !e.shiftKey) this.undo();
    else if (k === 'y' || (k === 'z' && e.shiftKey)) this.redo();
    else return;
    e.preventDefault();
    return;
  }
  if (e.altKey) return;
  if (e.key === 'Tab' && this.pointer && this.aimable(this.hover)) {
    // Tab (Shift+Tab back) turns the attachment angle like Shift + wheel.
    e.preventDefault();
    this.turnAttachment(e.shiftKey ? -1 : 1);
    return;
  }
  if (e.shiftKey && e.key.toLowerCase() === 'c') {
    e.preventDefault();
    void this.clean();
    return;
  }
  if (e.key === 'Escape') {
    // One step back per press (Leon 2026-12-15): an open menu, placing (ghost), an opened
    // group, a selection; then the default tool, Select.
    this.keys.reset();
    if (!this.menu.hidden) return this.closeMenu();
    if (this.placing || this.ghost) return this.resetPlacing();
    if (this.openGroup !== null) {
      this.openGroup = null;
      return this.clearSelection();
    }
    if (this.anySelected()) return this.clearSelection();
    if (this.tool !== 'select' && this.tool !== 'lasso') this.cb.onSelectTool?.();
    return;
  }
  if ((e.key === 'PageUp' || e.key === 'PageDown') && !e.ctrlKey && !e.metaKey && !e.altKey && this.anySelected()) {
    // Page up/down: one level forward/back; with Shift to the very front/back.
    e.preventDefault();
    const dir = e.key === 'PageUp' ? 1 : -1;
    if (e.shiftKey) this.restack(dir);
    else this.restackStep(dir);
    return;
  }
  if (e.key.startsWith('Arrow') && (this.anySelected())) {
    const dir = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } }[e.key];
    if (dir) {
      e.preventDefault();
      this.nudge(dir, e.shiftKey);
      return;
    }
  }
  const h = this.hover;
  if ((e.key === 'Delete' || e.key === 'Backspace') && (this.anySelected())) {
    for (const id of this.selection) if (this.mol.atoms.has(id)) this.mol.removeAtom(id);
    for (const id of this.textSelection) this.mol.texts.delete(id);
    for (const id of this.arrowSelection) this.mol.arrows.delete(id);
    for (const id of this.shapeSelection) this.mol.shapes.delete(id);
    for (const id of this.curveSelection) this.mol.curves.delete(id);
    this.clearSelections();
    this.hover = null;
    this.commit();
    e.preventDefault();
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (h) this.deleteItem(h);
    e.preventDefault();
    return;
  }
  if (h?.type === 'bond') {
    const b = this.mol.bonds.get(h.id)!;
    const k = e.key.toLowerCase();
    if (k === '1' || k === '2' || k === '3') {
      // A bold bond stays bold (bold double and triple bonds); other stereo marks go.
      const bold = b.stereo === 'bold' && b.kind === 'covalent';
      b.order = Number(k) as BondOrder;
      b.position = undefined;
      b.kind = 'covalent';
      b.stereo = bold ? 'bold' : 'none';
    } else if (k === 'w') this.applyBondKey(h.id, 'wedge');
    else if (k === 'h') this.applyBondKey(h.id, 'hash');
    else if (k === 'b') {
      // B toggles bold; the order is kept (bold double and triple bonds).
      if (b.stereo === 'bold') b.stereo = 'none';
      else applyBondTool(b, 'bold');
    }
    else if (k === 'y') applyBondTool(b, 'wavy');
    else if (k === 'd') this.applyBondKey(h.id, 'dative');
    else if (k === '-') applyBondTool(b, 'dashed');
    else if (k === '.') applyBondTool(b, 'dotted');
    else if (k === 'f') [b.a, b.b] = [b.b, b.a];
    else return;
    e.preventDefault();
    this.commit();
    return;
  }
  if (h?.type === 'haptic' || h?.type === 'bracket' || h?.type === 'text' || h?.type === 'arrow' || h?.type === 'curve' || h?.type === 'shape' || h?.type === 'fill') return;
  if (h?.type === 'atom' && (e.key === '.' || e.key === ':')) {
    const a = this.mol.atom(h.id);
    if (e.key === '.') {
      // Unpaired electrons: none -> radical -> diradical -> none.
      const next = ((a.radical ?? 0) + 1) % 3;
      a.radical = next === 0 ? undefined : (next as 1 | 2);
    } else {
      // Lone pairs: toggle what is visible; back at the view setting the atom follows it again.
      const byView = this.settings.lonePairs !== 'off';
      const show = !(a.lonePairs ?? byView);
      a.lonePairs = show === byView ? undefined : show;
    }
    e.preventDefault();
    this.commit();
    return;
  }
  if (h?.type === 'atom' && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '0')) {
    const a = this.mol.atom(h.id);
    a.charge = e.key === '0' ? 0 : a.charge + (e.key === '-' ? -1 : 1);
    e.preventDefault();
    this.commit();
    return;
  }
  const res = this.keys.press(e.key, performance.now());
  if (!res) return;
  e.preventDefault();
  if (res.type === 'pending') {
    const ex = this.examplesFor(res.prefix);
    this.cb.onStatus?.(`${res.prefix}… keep typing${ex ? ` (e.g. ${ex})` : ''}`);
    return;
  }
  // Only element symbols count towards the adaptive element buttons.
  const used = (replacesLast: boolean) => {
    if (!res.abbr) this.cb.onElementUsed?.(res.label, replacesLast);
  };
  if (res.upgrade && this.keyTarget !== null && this.mol.atoms.has(this.keyTarget)) {
    this.setLabel(this.keyTarget, res.label, res.abbr);
    used(this.lastKeyWasElement);
  } else if (h?.type === 'atom') {
    if (res.label !== 'C' || res.abbr || !this.toggleCarbonLabel(h.id)) this.setLabel(h.id, res.label, res.abbr);
    used(false);
    this.keyTarget = h.id;
  } else {
    // Empty space: create the atom under the cursor and keep it as the hover target.
    this.drawFrom = this.mol.peekId();
    const a = this.mol.addAtom('C', this.cursor.x, this.cursor.y);
    this.setLabel(a.id, res.label, res.abbr);
    used(false);
    this.hover = { type: 'atom', id: a.id };
    this.keyTarget = a.id;
  }
  this.lastKeyWasElement = !res.abbr;
  this.commit();
  this.cb.onStatus?.(this.describeHover());
}

export function examplesFor(this: Editor, prefix: string): string {
  const p = prefix.toLowerCase();
  const elements = [...'abcdefghiklmnorstuvy'].map((c) => p.charAt(0).toUpperCase() + p.slice(1) + c).filter(isElementSymbol);
  const groups = ABBREVIATIONS.map((g) => g.label).filter((l) => l.toLowerCase().startsWith(p) && l.length > p.length);
  return [...elements, ...groups].slice(0, 4).join(', ');
}

// ---------------------------------------------------------------- context menu
