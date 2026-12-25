/** Editor: pointer input (mouse, pen, touch): pressing, dragging and releasing, per tool. */
import { snapToBondGrid } from './nudge';
import { implicitHydrogens } from '../model/chemistry';
import { shownSymbol } from '../model/elements';
import { moveArrow, ringFillScaleAt, dist, type Arrow, type CurveEnd, type Shape, type Point } from '../model/molecule';
import { PART_ANGLE, labelExtents } from '../render/render';
import { addArrowPoint, freezeArrowControls, arrowName, removeArrowPoint } from '../render/arrows';
import { SHAPE_NAMES, radiusFromHandle } from '../render/shapes';
import { dropGroup } from './groups';
import { scaleObjects, SCALE_MAX, SCALE_MIN } from './align';
import { bendThrough } from '../render/curves';
import { attachStep, type Aim } from './place';
import { eraseAlong, eraseAt } from './erase';
import { applyStroke, freezeChain, nearestAtom, nearestBond } from './sketch';
import { type Hover, DOUBLE_TAP_MS, ROTATE_HOLD_MS, pointInPolygon, chemicalUnit } from './editor-shared';
import type { Editor } from './editor';

/**
 * The arrow a drag of the arrow tool from a to b draws: its direction snaps to the angle grid
 * (shift: free). A click without dragging gives a horizontal arrow of 2.5 bond lengths.
 */
export function newArrow(this: Editor, a: Point, b: Point, free = false): Arrow | null {
  const len = dist(a, b);
  if (len < 0.3) return null;
  let ang = Math.atan2(b.y - a.y, b.x - a.x);
  if (!free) {
    const step = (this.style.snapAngle * Math.PI) / 180;
    ang = Math.round(ang / step) * step;
  }
  return { id: 0, ...this.arrowStyle, x1: a.x, y1: a.y, x2: a.x + Math.cos(ang) * len, y2: a.y + Math.sin(ang) * len };
}

/** The shape a drag of the shape tool from a to b draws (shift: square or circle, lines on the angle grid). */
export function newShape(this: Editor, a: Point, b: Point, square: boolean): Shape | null {
  if (dist(a, b) < 0.15) return null;
  let [x2, y2] = [b.x, b.y];
  if (square && this.shapeKind !== 'line') {
    const s = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    [x2, y2] = [a.x + Math.sign(b.x - a.x || 1) * s, a.y + Math.sign(b.y - a.y || 1) * s];
  } else if (square) {
    const ar = this.newArrow(a, b);
    if (ar) [x2, y2] = [ar.x2, ar.y2];
  }
  return { id: 0, kind: this.shapeKind, x1: a.x, y1: a.y, x2, y2, ...(this.shapeKind === 'rect' && this.rectRadius > 0 ? { radius: this.rectRadius } : {}) };
}

/**
 * What a curved arrow end at p attaches to: an atom (lone pair or receiving atom), else a
 * bond, else the free point. `other` is the arrow's other end: an end never attaches to it.
 */
export function curveAnchor(this: Editor, p: Point, other?: CurveEnd): CurveEnd {
  const same = (e: CurveEnd) => !!other && JSON.stringify(e) === JSON.stringify(other);
  const k = this.fine();
  const a = nearestAtom(this.mol, p, 0.32 * k);
  if (a && !same({ atom: a.id })) return { atom: a.id };
  const b = nearestBond(this.mol, p, 0.2 * k);
  if (b && !same({ bond: b.id })) return { bond: b.id };
  return { x: p.x, y: p.y };
}

export function setHover(this: Editor, h: Hover): void {
  const same =
    h?.type === this.hover?.type &&
    h?.id === this.hover?.id &&
    (h?.type !== 'arrow' || (this.hover?.type === 'arrow' && h.part === this.hover.part && h.index === this.hover.index)) &&
    (h?.type !== 'curve' || (this.hover?.type === 'curve' && h.part === this.hover.part));
  if (same) return;
  this.hover = h;
  this.keys.reset();
  this.keyTarget = null;
  this.svg.classList.toggle('over-scale', h?.type === 'scale');
  this.renderOverlay();
  this.cb.onStatus?.(this.describeHover());
}

export function describeHover(this: Editor): string {
  const h = this.hover;
  if (!h) return '';
  if (h.type === 'scale') return 'Drag to scale the selection (5 % steps, Shift: free); structures too, their bonds then differ from the journal style';
  if (h.type === 'part') {
    const what = { H: 'Hydrogen', charge: 'Charge', iso: 'Mass number', label: 'Rest of the group label' }[h.part];
    return `${what} of the label · drag it round the symbol (snaps to the four sides, shift: 15° steps), Del puts it back where it goes automatically, right-click for the atom menu`;
  }
  if (h.type === 'partial') return 'Partial charge · drag to move it around the atom (shift: 15° steps), Del to remove, right-click for the atom menu';
  if (h.type === 'atom') {
    const a = this.mol.atom(h.id);
    if (a.abbr) return `Group ${a.abbr} · type a symbol or abbreviation, right-click for more`;
    const hc = implicitHydrogens(this.mol, a);
    return `Atom ${a.isotope ?? ''}${shownSymbol(a.el)}${hc ? `H${hc > 1 ? hc : ''}` : ''}${a.charge ? ` (charge ${a.charge > 0 ? '+' : ''}${a.charge})` : ''} · type a symbol or group (OMe, Ph...), +/− for charge, right-click for more`;
  }
  if (h.type === 'bond') return 'Bond · 1/2/3 order, W wedge, H hash, B bold, D dative (D + W/H: dative wedge), - dashed, . dotted, F flip, Del delete';
  if (h.type === 'bracket') return 'Brackets · drag to move, right-click for charge or n, Del delete';
  if (h.type === 'text') return 'Text · drag to move, click with the text tool or right-click to edit, Del delete';
  if (h.type === 'fill') return 'Ring fill, size handle · drag towards the centre to make the fill smaller, outwards for the whole ring';
  if (h.type === 'shape') {
    const name = SHAPE_NAMES[this.mol.shapes.get(h.id)?.kind ?? 'rect'];
    if (h.part === 'radius') return `${name}, corner radius · drag towards the middle to round the corners, into the corner for square ones`;
    if (h.part !== 'body') return `${name} · drag the handle to resize (shift: square / angle grid)`;
    return `${name} · drag to move, right-click for kind, dashed outline and fill, Del delete`;
  }
  if (h.type === 'curve') {
    const what = this.mol.curves.get(h.id)?.kind === 'single' ? 'Fishhook arrow (one electron)' : 'Curved arrow (electron pair)';
    if (h.part !== 'body') return `${what}, ${h.part === 'head' ? 'head' : 'tail'} · drag onto another atom or bond`;
    return `${what} · drag to bend it (or to the other side), right-click for kind and side, Del delete`;
  }
  if (h.type === 'arrow') {
    const arw = this.mol.arrows.get(h.id);
    const name = arw ? arrowName(arw) : 'Reaction';
    if (h.part === 'bend') return `${name} arrow, bend handle · drag to bend the arrow (adds a through point)`;
    if (h.part === 'point') return `${name} arrow, through point · drag to move it, drag a round handle for its tangent, double-click to remove`;
    if (h.part === 'handle') return `${name} arrow, tangent handle · drag to shape the curve (shift: angle grid)`;
    if (h.part !== 'body') return `${name} arrow, ${h.part === 'head' ? 'head' : 'tail'} end · drag to change length and direction (snaps to the angle grid, shift: free)`;
    const bent = !!this.mol.arrows.get(h.id)?.via?.length;
    if (bent && !this.arrowSelection.has(h.id)) return `${name} arrow · drag the curve to add a point there (the shape stays), click to select (then drag to move), double-click or right-click for conditions and kind, Del delete`;
    return `${name} arrow · drag to move, drag the round handle in the middle to bend, double-click or right-click for conditions and kind, Del delete`;
  }
  return 'η bond · Del delete, right-click for more';
}

/** A pointer gesture ends: atoms it drew get the automatic H rule (Settings → Auto H) at its commit. */
export function pointerUp(this: Editor, e: PointerEvent): void {
  try {
    this.onPointerUp(e);
  } finally {
    this.drawFrom = null;
  }
}

export function onPointerDown(this: Editor, e: PointerEvent): void {
  if (e.button === 2) return;
  this.drawFrom = this.mol.peekId();
  if (!this.menu.hidden) {
    // A press on the drawing while a context menu is open only closes the menu.
    this.closeMenu();
    return;
  }
  if (e.pointerType === 'pen') {
    this.penDown = true;
    if (!this.penUsed && this.penFingersPan) this.cb.onStatus?.('Pen: the pen draws, one finger moves the drawing, two fingers zoom. A resting hand is ignored.');
    this.penUsed = true;
  }
  if (e.pointerType === 'touch' && (this.penDown || (e.width >= 40 && e.height >= 40))) {
    // Palm rejection: a hand resting on the screen while the pen draws (or a large contact area).
    this.ignoredPointers.add(e.pointerId);
    return;
  }
  this.svg.setPointerCapture(e.pointerId);
  if (e.pointerType === 'touch') {
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.touches.size === 2) {
      this.startPinch();
      return;
    }
    if (this.touches.size > 2 || this.gesture?.mode === 'pinch') return;
    if (this.penUsed && this.penFingersPan) {
      // Once a pen is used, a finger moves the drawing (the pen draws).
      this.gesture = { mode: 'pan', last: { x: e.clientX, y: e.clientY } };
      return;
    }
  }
  const p = this.toModel(e);
  if (this.bondPicker) {
    // Marking cleavage sites: a bond or an η bond toggles, anything else is ignored (nothing is drawn).
    const hit = this.hitTest(p);
    if (hit?.type === 'bond' || hit?.type === 'haptic') this.bondPicker(hit.id);
    return;
  }
  if (e.pointerType !== 'mouse') {
    // Touch / pen: there is no hover, so hit-test here; a long press opens the context menu.
    this.setHover(this.hitTest(p));
    window.clearTimeout(this.longPress?.timer);
    const start = { x: e.clientX, y: e.clientY };
    this.longPress = {
      start,
      timer: window.setTimeout(() => {
        this.longPress = null;
        if (!this.hitTest(p) && !this.ringAt(p)) return;
        this.gesture = null;
        this.preview = null;
        this.ghost = null;
        this.badge.hidden = true;
        this.renderOverlay();
        this.openMenuAt(p, start.x, start.y);
      }, 550),
    };
  }
  if (e.button === 1 || (e.button === 0 && e.altKey)) {
    this.gesture = { mode: 'pan', last: { x: e.clientX, y: e.clientY } };
    return;
  }
  if (this.hover?.type === 'scale') {
    const box = this.selectionBox();
    const sh = this.scaleHandle();
    if (box && sh) {
      const origin = { x: box.x1, y: box.y1 };
      this.gesture = { mode: 'scale', orig: this.mol.clone(), origin, d0: Math.max(0.05, dist(origin, sh)), factor: 1 };
      return;
    }
  }
  if (this.hover?.type === 'part') {
    // H, charge or mass number moves round its symbol (any tool).
    this.gesture = { mode: 'part', id: this.hover.id, part: this.hover.part, moved: false };
    return;
  }
  if (this.hover?.type === 'partial') {
    // A partial charge moves on a circle around its atom (any tool).
    this.gesture = { mode: 'partial', id: this.hover.id, moved: false };
    return;
  }
  // A bent arrow that is not selected: dragging its curve adds a point (handled below).
  const bentFree = this.hover?.type === 'arrow' && !e.shiftKey && !!this.mol.arrows.get(this.hover.id)?.via?.length && !this.arrowSelection.has(this.hover.id);
  // A click outside the opened group closes it.
  if (this.openGroup !== null && (this.tool === 'select' || this.tool === 'lasso') && this.groupAt(this.hover) !== this.openGroup) this.closeGroup();
  const objSet = (this.tool === 'select' || this.tool === 'lasso') && !bentFree ? this.objectSet(this.hover) : null;
  if (objSet) {
    // Select tools: texts, arrows, curved arrows and shapes are selected like atoms (shift
    // adds or removes) and dragged with the whole selection; a double click opens their menu.
    const h = this.hover!;
    const now = performance.now();
    const last = this.lastSelectTap;
    const double = !!last && now - last.time < DOUBLE_TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 12;
    this.lastSelectTap = double ? null : { time: now, x: e.clientX, y: e.clientY, count: 1 };
    if (double && this.openGroupAt(h)) {
      // Into the group: only this object is selected now.
      objSet.add(h.id);
      this.gesture = null;
      this.renderOverlay();
      this.emitChange();
      this.cb.onStatus?.('Group opened: click its parts one by one · click outside the group to close it');
      return;
    }
    if (double && h.type !== 'text') {
      this.gesture = null;
      const [cx, cy] = [e.clientX, e.clientY];
      window.setTimeout(() => this.openMenuAt(p, cx, cy), 0);
      return;
    }
    if (e.shiftKey) {
      const grp = (h.type === 'text' ? this.mol.texts : h.type === 'arrow' ? this.mol.arrows : h.type === 'shape' ? this.mol.shapes : this.mol.curves).get(h.id)?.group;
      if (objSet.has(h.id)) {
        objSet.delete(h.id);
        if (grp !== undefined && grp !== this.openGroup) dropGroup(this.mol, this.selectionSets(), grp);
      } else {
        objSet.add(h.id);
        this.selectGroups();
      }
      this.gesture = null;
      this.renderOverlay();
      this.emitChange();
      this.cb.onStatus?.(this.describeSelection());
      return;
    }
    if (!objSet.has(h.id)) {
      this.clearSelections();
      objSet.add(h.id);
      this.renderOverlay();
      this.emitChange();
    }
    this.gesture = this.selectionDrag(p);
    if (double && h.type === 'text' && this.gesture.mode === 'drag') this.gesture.editText = h.id;
    return;
  }
  if (this.hover?.type === 'text' && this.tool !== 'erase') {
    // A text box is moved by dragging it (any tool but the eraser); a click with the text
    // tool edits it. A selected text box moves with the whole selection.
    const id = this.hover.id;
    const withSel = this.textSelection.has(id);
    this.gesture = {
      mode: 'drag',
      atoms: withSel ? [...this.selection] : [],
      brackets: withSel ? this.bracketsOfSelection() : [],
      texts: withSel ? [...this.textSelection] : [id],
      arrows: withSel ? [...this.arrowSelection] : [],
      shapes: withSel ? [...this.shapeSelection] : [],
      curves: withSel ? [...this.curveSelection] : [],
      editText: this.tool === 'text' ? id : undefined,
      start: p,
      last: p,
      moved: false,
    };
    return;
  }
  if (this.hover?.type === 'fill' && this.tool !== 'erase') {
    this.gesture = { mode: 'fillScale', id: this.hover.id, moved: false };
    return;
  }
  if (this.hover?.type === 'shape' && this.tool !== 'erase' && this.tool !== 'curve' && this.tool !== 'arrow') {
    const { id, part } = this.hover;
    if (part !== 'body') {
      this.gesture = { mode: 'shapeEnd', id, end: part, moved: false };
      return;
    }
    const withSel = this.shapeSelection.has(id);
    this.gesture = {
      mode: 'drag',
      atoms: withSel ? [...this.selection] : [],
      brackets: withSel ? this.bracketsOfSelection() : [],
      texts: withSel ? [...this.textSelection] : [],
      arrows: withSel ? [...this.arrowSelection] : [],
      shapes: withSel ? [...this.shapeSelection] : [id],
      curves: withSel ? [...this.curveSelection] : [],
      start: p,
      last: p,
      moved: false,
    };
    return;
  }
  if (this.tool === 'shape') {
    this.gesture = { mode: 'shape', start: p, end: p, square: false };
    return;
  }
  if (this.hover?.type === 'curve' && this.tool !== 'erase') {
    const { id, part } = this.hover;
    const c = this.mol.curves.get(id)!;
    this.gesture = part === 'body' ? { mode: 'curveBend', id, moved: false } : { mode: 'curveEnd', id, end: part, orig: part === 'head' ? c.to : c.from, moved: false };
    return;
  }
  if (this.tool === 'curve') {
    this.gesture = { mode: 'curve', from: this.curveAnchor(p), start: p, end: p };
    return;
  }
  if (this.hover?.type === 'arrow' && this.tool !== 'erase') {
    const { id, part, index } = this.hover;
    const client = { x: e.clientX, y: e.clientY };
    if (part === 'point' || part === 'handle') {
      // A through point: drag to move it (alt: its tangent handle), double click removes it.
      const now = performance.now();
      const last = this.lastSelectTap;
      const double = !!last && now - last.time < DOUBLE_TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 12;
      this.lastSelectTap = double ? null : { time: now, x: e.clientX, y: e.clientY, count: 1 };
      const ar = this.mol.arrows.get(id)!;
      if (double && part === 'point' && index !== undefined) {
        removeArrowPoint(ar, index);
        this.commit();
        this.setHover({ type: 'arrow', id, part: 'body' });
        this.cb.onStatus?.('Through point removed');
        return;
      }
      // The round tangent handles (or Ctrl/⌘ on the point) set the tangent; Alt is panning.
      const handle = part === 'handle' || e.ctrlKey || e.metaKey;
      // From now on every point keeps its own controls: the tangent changes only here.
      if (handle) freezeArrowControls(ar);
      this.gesture = { mode: 'arrowPoint', id, index, handle, inHandle: part === 'handle' && this.hover.inHandle, start: p, moved: false, client };
      return;
    }
    if (part === 'bend') {
      // The round handle in the middle: any tool bends the arrow there.
      const ar = this.mol.arrows.get(id)!;
      const mid = { x: (ar.x1 + ar.x2) / 2, y: (ar.y1 + ar.y2) / 2 };
      this.gesture = { mode: 'arrowPoint', id, handle: false, start: mid, moved: false, client };
      return;
    }
    if (part !== 'body') {
      this.gesture = { mode: 'arrowEnd', id, end: part, moved: false };
      return;
    }
    const curved = !!this.mol.arrows.get(id)?.via?.length;
    if ((this.tool === 'arrow' || curved) && !this.arrowSelection.has(id)) {
      // The arrow tool, and any tool on a bent arrow, adds a through point where the body is
      // dragged (on the curve: its shape stays). A click opens the menu (arrow tool) or selects.
      const now = performance.now();
      const last = this.lastSelectTap;
      const double = !!last && now - last.time < DOUBLE_TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 12;
      this.lastSelectTap = double ? null : { time: now, x: e.clientX, y: e.clientY, count: 1 };
      if (double) {
        this.gesture = null;
        const [cx, cy] = [e.clientX, e.clientY];
        window.setTimeout(() => this.openArrowMenu(id, cx, cy), 0);
        return;
      }
      this.gesture = { mode: 'arrowPoint', id, handle: false, start: p, moved: false, client };
      return;
    }
    // The body moves the arrow (with the whole selection when the arrow is selected). A click
    // with the arrow or text tool, or a double click, opens its menu.
    const withSel = this.arrowSelection.has(id);
    const now = performance.now();
    const last = this.lastSelectTap;
    const double = !!last && now - last.time < DOUBLE_TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 12;
    this.lastSelectTap = double ? null : { time: now, x: e.clientX, y: e.clientY, count: 1 };
    if (double) {
      this.gesture = null;
      const [cx, cy] = [e.clientX, e.clientY];
      window.setTimeout(() => this.openArrowMenu(id, cx, cy), 0);
      return;
    }
    this.gesture = {
      mode: 'drag',
      atoms: withSel ? [...this.selection] : [],
      brackets: withSel ? this.bracketsOfSelection() : [],
      texts: withSel ? [...this.textSelection] : [],
      arrows: withSel ? [...this.arrowSelection] : [id],
      shapes: withSel ? [...this.shapeSelection] : [],
      curves: withSel ? [...this.curveSelection] : [],
      editArrow: this.tool === 'arrow' || this.tool === 'text' ? id : undefined,
      start: p,
      last: p,
      moved: false,
    };
    return;
  }
  if (this.tool === 'arrow') {
    this.gesture = { mode: 'arrow', start: p, end: p, free: false };
    return;
  }
  if (this.tool === 'plus') {
    // A "+" between the structures of a scheme, centred on the click (on the maths axis).
    const fs = this.style.fontSize / this.style.bondLength;
    const t = this.mol.addText(p.x, p.y - 0.62 * fs, '+');
    const e = this.textExtent(t);
    t.x = p.x - (e.x2 - e.x1) / 2;
    this.gesture = null;
    this.commit();
    return;
  }
  if (this.tool === 'text') {
    // A new text box: the click marks the start of its first line.
    const t = this.mol.addText(p.x, p.y - (this.style.fontSize * 0.6) / this.style.bondLength, '');
    this.gesture = null;
    this.render();
    // Opened after this press has finished (a press outside an open menu closes it).
    const [cx, cy] = [e.clientX, e.clientY];
    window.setTimeout(() => this.openTextMenu(t.id, cx, cy, true), 0);
    return;
  }
  if (this.tool === 'bracket' && this.hover?.type !== 'bracket') {
    this.gesture = { mode: 'bracket', start: p, end: p };
    return;
  }
  if (this.hover?.type === 'bracket' && this.tool !== 'erase') {
    // A bracket pair is moved by dragging either bracket (any tool but the eraser).
    this.gesture = { mode: 'drag', atoms: [], brackets: [this.hover.id], start: p, last: p, moved: false };
    return;
  }
  if (this.tool === 'select' || this.tool === 'lasso') {
    const h = this.hover;
    const hitAtoms =
      h?.type === 'atom' ? [h.id] : h?.type === 'bond' ? [this.mol.bonds.get(h.id)!.a, this.mol.bonds.get(h.id)!.b] : [];
    // Double click / double tap on an atom or bond selects the chemical unit it belongs to
    // (its ring, or the chain between rings); a triple click the whole connected structure.
    // On an empty spot a double click selects everything.
    const now = performance.now();
    const last = this.lastSelectTap;
    const repeat = !!last && now - last.time < DOUBLE_TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 12;
    const taps = repeat ? Math.min(3, last!.count + 1) : 1;
    this.lastSelectTap = taps >= 3 ? null : { time: now, x: e.clientX, y: e.clientY, count: taps };
    const double = taps >= 2;
    if (taps === 2 && hitAtoms.length && this.openGroupAt(h)) {
      // Into the group: the structure double-clicked is selected on its own.
      for (const id of this.connected(hitAtoms[0])) this.selection.add(id);
      this.lastSelectTap = null;
      this.gesture = this.selectionDrag(p);
      this.renderOverlay();
      this.emitChange();
      this.cb.onStatus?.('Group opened: click its parts one by one · click outside the group to close it');
      return;
    }
    if (taps === 2 && hitAtoms.length) {
      if (!e.shiftKey) this.selection.clear();
      for (const id of chemicalUnit(this.mol, h as { type: 'atom' | 'bond'; id: number })) this.selection.add(id);
      this.renderOverlay();
      this.emitChange();
      this.cb.onStatus?.(`Unit selected (${this.selection.size} atoms) · triple click: whole structure · drag to move, Del to delete`);
    }
    if (double && !hitAtoms.length) {
      this.gesture = null;
      this.selectAll();
      this.cb.onStatus?.(`Everything selected (${this.selection.size} atoms) · drag to move, Del to delete, Esc to clear`);
      return;
    }
    if (taps === 3) {
      if (!e.shiftKey) this.selection.clear();
      for (const id of this.connected(hitAtoms[0])) this.selection.add(id);
      this.renderOverlay();
      this.emitChange();
      this.cb.onStatus?.(`Structure selected (${this.selection.size} atoms) · drag to move, Del to delete, Esc to clear`);
    }
    if (hitAtoms.length) {
      // Drag the selection; an unselected atom or bond is selected first (shift adds to it).
      if (!hitAtoms.every((id) => this.selection.has(id))) {
        if (!e.shiftKey) this.selection.clear();
        for (const id of hitAtoms) this.selection.add(id);
        this.renderOverlay();
        this.emitChange();
      }
      // Brackets around a fully selected part, and selected text boxes, move with it.
      this.gesture = this.selectionDrag(p);
      // Holding still on the selection turns the press into a rotation about this atom/bond.
      const pivot =
        h!.type === 'atom'
          ? { x: this.mol.atom(h!.id).x, y: this.mol.atom(h!.id).y }
          : this.mol.centroid(hitAtoms);
      window.clearTimeout(this.rotateHold?.timer);
      this.rotateHold = {
        start: { x: e.clientX, y: e.clientY },
        timer: window.setTimeout(() => this.startRotate(pivot), ROTATE_HOLD_MS),
      };
      return;
    }
    this.gesture = { mode: 'select', points: [p], add: e.shiftKey };
    return;
  }
  if (this.tool === 'align') {
    // Snap to grid tool: a click on a bond turns it to the nearest grid angle; shift turns the whole
    // structure, or only the selected part when the bond lies in the selection.
    this.gesture = null;
    if (this.hover?.type === 'bond') this.alignBondTo(this.hover.id, e.shiftKey, 0);
    return;
  }
  if (this.tool === 'erase') {
    // The eraser removes everything it touches while the button is held.
    const changed = eraseAt(this.mol, p);
    this.gesture = { mode: 'erase', last: p, changed };
    if (changed) this.afterErase();
    return;
  }
  if (this.tool === 'draw' && (this.placing || this.template.kind === 'ring')) {
    // Rings and templates: the press shows where it goes, a drag aims it, the release sets it.
    const hit = this.placing ? null : this.placeHit(this.hover);
    const shift = e.shiftKey && !this.shiftTurned;
    const aim: Aim = this.currentAim();
    this.gesture = { mode: 'place', start: p, hit, aim, shift };
    this.updateGhost({ at: p, hit, aim, shift });
    return;
  }
  this.gesture = { mode: 'stroke', points: [p], times: [performance.now()] };
  this.startStrokeFade();
}

export function onPointerMove(this: Editor, e: PointerEvent): void {
  if (this.ignoredPointers.has(e.pointerId)) return;
  if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (this.gesture?.mode === 'pinch') {
    if (this.touches.size >= 2) this.updatePinch();
    return;
  }
  const p = this.toModel(e);
  // Mouse and hovering pen: the pointer position (paste, ghost preview).
  if (e.pointerType !== 'touch') this.pointer = p;
  if (this.rotateHold && Math.hypot(e.clientX - this.rotateHold.start.x, e.clientY - this.rotateHold.start.y) > 6) {
    window.clearTimeout(this.rotateHold.timer);
    this.rotateHold = null;
  }
  if (this.longPress && Math.hypot(e.clientX - this.longPress.start.x, e.clientY - this.longPress.start.y) > 8) {
    window.clearTimeout(this.longPress.timer);
    this.longPress = null;
  }
  this.cursor = p;
  const g = this.gesture;
  if (!g) {
    const near = [...this.mol.ringFills.values()].find((f) => f.atoms.every((id) => this.mol.atoms.has(id)) && pointInPolygon(p, f.atoms.map((id) => this.mol.atom(id))));
    const nearId = near?.id ?? null;
    const changed = nearId !== this.fillNear;
    this.fillNear = nearId;
    this.setHover(this.hitTest(p));
    if (changed) this.renderOverlay();
    // A new atom or bond under the pointer starts again from the automatic attachment angle.
    const key = this.placing ? 'place' : `${this.hover?.type ?? ''}:${this.hover && 'id' in this.hover ? this.hover.id : ''}`;
    if (key !== this.attachKey) {
      this.attachKey = key;
      if (!this.placing) {
        this.attachAngle = 0;
        this.attachFlip = false;
      }
    }
    if (e.pointerType !== 'touch') this.updateGhost();
    return;
  }
  if (g.mode === 'place') {
    // Dragging aims the ring or template: towards the pointer, on the 30° grid.
    g.aim = dist(p, g.start) > 0.35 * this.fine() ? { towards: p, grid: attachStep(this.zoom) } : this.currentAim();
    g.link = this.ringLink(g, p);
    this.updateGhost({ at: g.start, hit: g.hit, aim: g.aim, shift: g.shift, link: g.link });
    if (g.link && !this.linkHinted) {
      this.linkHinted = true;
      this.cb.onStatus?.(g.link.kind === 'from' ? 'Release: a ring bonded to the atom · drag back closer to aim a ring on the atom itself' : 'Release on the atom: a ring here, bonded to it');
    }
    return;
  }
  if (g.mode === 'fillScale') {
    const f = this.mol.ringFills.get(g.id);
    if (!f) return;
    const sc = ringFillScaleAt(this.mol, f, p);
    if (sc >= 1) delete f.scale;
    else f.scale = sc;
    g.moved = true;
    this.render();
    this.cb.onStatus?.(`Fill size ${Math.round((f.scale ?? 1) * 100)} %`);
    return;
  }
  if (g.mode === 'scale') {
    // Steps of 5 % (Shift: free), about the opposite corner of the selection.
    const raw = Math.max(SCALE_MIN, Math.min(SCALE_MAX, dist(g.origin, p) / g.d0));
    const f = e.shiftKey ? raw : Math.max(0.05, Math.round(raw * 20) / 20);
    if (f === g.factor) return;
    g.factor = f;
    this.mol = g.orig.clone();
    scaleObjects(this.mol, this.style, this.objectSelection(), f, g.origin);
    this.render();
    this.cb.onStatus?.(`Scale ${Math.round(f * 100)} % · Shift: free · Esc after release: Ctrl+Z`);
    return;
  }
  if (g.mode === 'erase') {
    if (eraseAlong(this.mol, g.last, p)) {
      g.changed = true;
      this.afterErase();
    }
    g.last = p;
    return;
  }
  if (g.mode === 'pan') {
    this.view.ox -= (e.clientX - g.last.x) / this.view.s;
    this.view.oy -= (e.clientY - g.last.y) / this.view.s;
    g.last = { x: e.clientX, y: e.clientY };
    this.renderView();
  } else if (g.mode === 'select') {
    g.points.push(p);
    this.renderOverlay();
  } else if (g.mode === 'bracket' || g.mode === 'arrow') {
    g.end = p;
    if (g.mode === 'arrow') g.free = e.shiftKey;
    this.renderOverlay();
  } else if (g.mode === 'curve') {
    g.end = p;
    this.renderOverlay();
  } else if (g.mode === 'shape') {
    g.end = p;
    g.square = e.shiftKey;
    this.renderOverlay();
  } else if (g.mode === 'shapeEnd' && g.end === 'radius') {
    const sh = this.mol.shapes.get(g.id);
    if (!sh) return;
    const r = radiusFromHandle(sh, p);
    if (sh.kind === 'roundrect') sh.kind = 'rect';
    if (r > 0) sh.radius = r;
    else delete sh.radius;
    this.rectRadius = r;
    g.moved = true;
    this.render();
  } else if (g.mode === 'shapeEnd') {
    const sh = this.mol.shapes.get(g.id);
    if (!sh) return;
    let q = p;
    if (e.shiftKey) {
      const fixed = g.end === 'corner' ? { x: sh.x1, y: sh.y1 } : { x: sh.x2, y: sh.y2 };
      const kind = this.shapeKind;
      this.shapeKind = sh.kind;
      const ns = this.newShape(fixed, p, true);
      this.shapeKind = kind;
      if (ns) q = { x: ns.x2, y: ns.y2 };
    }
    if (g.end === 'corner') [sh.x2, sh.y2] = [q.x, q.y];
    else [sh.x1, sh.y1] = [q.x, q.y];
    g.moved = true;
    this.render();
  } else if (g.mode === 'curveBend') {
    const c = this.mol.curves.get(g.id);
    const b = c && bendThrough(this.mol, c, p);
    if (!c || b === null || b === undefined) return;
    c.bend = Math.round(b * 1000) / 1000;
    g.moved = true;
    this.render();
  } else if (g.mode === 'curveEnd') {
    const c = this.mol.curves.get(g.id);
    if (!c) return;
    // While dragging, the end follows the pointer; it attaches on release.
    if (g.end === 'head') c.to = { x: p.x, y: p.y };
    else c.from = { x: p.x, y: p.y };
    g.moved = true;
    this.render();
  } else if (g.mode === 'arrowPoint') {
    const ar = this.mol.arrows.get(g.id);
    if (!ar) return;
    if (g.index === undefined) {
      if (dist(g.start, p) < 0.08) return;
      g.index = addArrowPoint(ar, g.start);
    }
    const v = ar.via?.[g.index];
    if (!v) return;
    // The point keeps its distance to the pointer (a point inserted on the curve stays on it
    // until the pointer moves, and does not jump to where the curve was grabbed).
    g.offset ??= { x: v.x - g.start.x, y: v.y - g.start.y };
    if (g.handle && g.inHandle) {
      // The incoming tangent handle; the outgoing one turns with it (smooth), keeping its length.
      let [ix, iy] = [p.x - v.x, p.y - v.y];
      if (e.shiftKey) {
        const step = (this.style.snapAngle * Math.PI) / 180;
        const ang = Math.round(Math.atan2(iy, ix) / step) * step;
        const r = Math.hypot(ix, iy);
        [ix, iy] = [Math.cos(ang) * r, Math.sin(ang) * r];
      }
      const lh = Math.hypot(v.hx ?? 0, v.hy ?? 0);
      const li = Math.hypot(ix, iy) || 1;
      [v.ix, v.iy, v.hx, v.hy] = [ix, iy, (-ix / li) * lh, (-iy / li) * lh];
    } else if (g.handle) {
      // The tangent handle: shift keeps its direction on the angle grid.
      let [hx, hy] = [p.x - v.x, p.y - v.y];
      if (e.shiftKey) {
        const step = (this.style.snapAngle * Math.PI) / 180;
        const ang = Math.round(Math.atan2(hy, hx) / step) * step;
        const r = Math.hypot(hx, hy);
        [hx, hy] = [Math.cos(ang) * r, Math.sin(ang) * r];
      }
      // An own incoming control turns with it (smooth), keeping its length.
      if (v.ix !== undefined && v.iy !== undefined) {
        const li = Math.hypot(v.ix, v.iy);
        const lh = Math.hypot(hx, hy) || 1;
        [v.ix, v.iy] = [(-hx / lh) * li, (-hy / lh) * li];
      }
      [v.hx, v.hy] = [hx, hy];
    } else [v.x, v.y] = [p.x + g.offset.x, p.y + g.offset.y];
    g.moved = true;
    this.render();
  } else if (g.mode === 'arrowEnd') {
    const ar = this.mol.arrows.get(g.id);
    if (!ar) return;
    const fixed = g.end === 'head' ? { x: ar.x1, y: ar.y1 } : { x: ar.x2, y: ar.y2 };
    const moved = this.newArrow(fixed, p, e.shiftKey);
    if (!moved) return;
    if (g.end === 'head') [ar.x2, ar.y2] = [moved.x2, moved.y2];
    else [ar.x1, ar.y1] = [moved.x2, moved.y2];
    g.moved = true;
    this.render();
  } else if (g.mode === 'partial') {
    const a = this.mol.atoms.get(g.id);
    if (!a) return;
    let deg = (Math.atan2(p.y - a.y, p.x - a.x) * 180) / Math.PI;
    if (e.shiftKey) deg = Math.round(deg / 15) * 15; // shift: steps of 15°
    a.partialAngle = Math.round(deg * 10) / 10;
    g.moved = true;
    this.render();
  } else if (g.mode === 'part') {
    const a = this.mol.atoms.get(g.id);
    if (!a) return;
    let deg = (Math.atan2(p.y - a.y, p.x - a.x) * 180) / Math.PI;
    if (e.shiftKey) deg = Math.round(deg / 15) * 15;
    // Near one of the four sides the part snaps onto it (the usual typesetting there).
    const side = Math.round(deg / 90) * 90;
    if (Math.abs(deg - side) < 8) deg = side;
    a[PART_ANGLE[g.part]] = Math.round(deg * 10) / 10;
    g.moved = true;
    this.render();
  } else if (g.mode === 'rotate') {
    this.updateRotate(p, e.shiftKey, { x: e.clientX, y: e.clientY });
  } else if (g.mode === 'drag') {
    if (this.rotateHold) return; // still deciding between drag and rotate
    if (g.atoms.length === 1 && !g.texts?.length && !g.brackets?.length && !g.arrows?.length && !g.shapes?.length) {
      // A single atom (label): with shift its bond snaps to the angle grid.
      const a = this.mol.atom(g.atoms[0]);
      g.origin ??= { x: a.x - (g.last.x - g.start.x), y: a.y - (g.last.y - g.start.y) };
      const raw = { x: g.origin.x + p.x - g.start.x, y: g.origin.y + p.y - g.start.y };
      const q = e.shiftKey ? snapToBondGrid(this.mol, a.id, raw, this.style.snapAngle) : raw;
      [a.x, a.y] = [q.x, q.y];
    } else
      for (const id of g.atoms) {
        const a = this.mol.atom(id);
        a.x += p.x - g.last.x;
        a.y += p.y - g.last.y;
      }
    for (const id of g.brackets ?? []) {
      const br = this.mol.brackets.get(id);
      if (!br) continue;
      br.x1 += p.x - g.last.x;
      br.x2 += p.x - g.last.x;
      br.y1 += p.y - g.last.y;
      br.y2 += p.y - g.last.y;
    }
    for (const id of [...(g.texts ?? []), ...this.numbersOf(g.atoms, g.texts)]) {
      const t = this.mol.texts.get(id);
      if (!t) continue;
      t.x += p.x - g.last.x;
      t.y += p.y - g.last.y;
    }
    for (const id of g.arrows ?? []) {
      const ar = this.mol.arrows.get(id);
      if (ar) moveArrow(ar, p.x - g.last.x, p.y - g.last.y);
    }
    for (const id of g.curves ?? []) {
      const c = this.mol.curves.get(id);
      if (!c) continue;
      // Ends on atoms or bonds follow them; free ends move.
      for (const end of [c.from, c.to]) if ('x' in end) [end.x, end.y] = [end.x + p.x - g.last.x, end.y + p.y - g.last.y];
    }
    for (const id of g.shapes ?? []) {
      const sh = this.mol.shapes.get(id);
      if (!sh) continue;
      [sh.x1, sh.x2] = [sh.x1 + p.x - g.last.x, sh.x2 + p.x - g.last.x];
      [sh.y1, sh.y2] = [sh.y1 + p.y - g.last.y, sh.y2 + p.y - g.last.y];
    }
    g.last = p;
    g.moved = true;
    this.render();
  } else {
    g.points.push(p);
    g.times.push(performance.now());
    this.updateStrokePreview(e);
    this.renderOverlay();
  }
}

/** While a stroke is drawn, redraws the overlay now and then so that the pen trace fades out. */
export function startStrokeFade(this: Editor): void {
  const tick = () => {
    if (this.gesture?.mode !== 'stroke') return;
    this.renderOverlay();
    window.setTimeout(tick, 80);
  };
  window.setTimeout(tick, 80);
}

/**
 * Live preview while sketching: the stroke is applied to a copy of the drawing, the new bonds
 * are shown as a faint ghost, and a badge next to the cursor says how many atoms would be added.
 */
export function updateStrokePreview(this: Editor, e: PointerEvent): void {
  const g = this.gesture;
  if (g?.mode !== 'stroke' || this.tool !== 'draw') return;
  const pts = g.points;
  const length = pts.reduce((s, q, i) => (i ? s + dist(pts[i - 1], q) : 0), 0);
  if (length < 0.3) {
    this.preview = null;
    this.badge.hidden = true;
    return;
  }
  const copy = this.mol.clone();
  const firstNewId = copy.newId();
  const res = applyStroke(copy, pts, this.bondTool, g.frozen);
  // The chain drawn so far keeps its place while the stroke goes on (all but the last two vertices).
  g.frozen = freezeChain(this.mol, copy, res, pts, g.frozen);
  const added = copy.atoms.size - this.mol.atoms.size;
  const newBonds = [...copy.bonds.values()].filter((b) => b.id > firstNewId);
  this.preview = { mol: copy, bonds: newBonds.map((b) => b.id) };
  let text: string;
  if (res.kind === 'order') text = 'bond order +1';
  else if (res.kind === 'aromatic') text = 'aromatic ring';
  else if (res.kind === 'haptic') text = `η${res.atoms.length - 1} bond`;
  else if (res.kind === 'ring') text = `${res.atoms.length}-ring · +${added} atom${added === 1 ? '' : 's'}`;
  else text = `+${added} atom${added === 1 ? '' : 's'}`;
  const wrap = this.svg.parentElement!.getBoundingClientRect();
  this.badge.textContent = text;
  this.badge.style.left = `${e.clientX - wrap.left + 14}px`;
  this.badge.style.top = `${e.clientY - wrap.top + 14}px`;
  this.badge.hidden = false;
}

export function onPointerUp(this: Editor, e: PointerEvent): void {
  if (this.ignoredPointers.delete(e.pointerId)) return;
  if (e.pointerType === 'pen') this.penDown = false;
  const wasTouch = this.touches.delete(e.pointerId);
  if (this.gesture?.mode === 'pinch') {
    // Lifting one finger ends the zoom; the other one just pans until it is lifted too.
    const [rest] = [...this.touches.values()];
    this.gesture = rest ? { mode: 'pan', last: rest } : null;
    return;
  }
  if (wasTouch && this.touches.size > 0 && !this.gesture) return;
  if (this.longPress) {
    window.clearTimeout(this.longPress.timer);
    this.longPress = null;
  }
  if (this.rotateHold) {
    window.clearTimeout(this.rotateHold.timer);
    this.rotateHold = null;
  }
  const g = this.gesture;
  this.gesture = null;
  this.preview = null;
  this.badge.hidden = true;
  this.wheelEl.hidden = true;
  if (!g) return;
  const p = this.toModel(e);
  if (g.mode === 'scale') {
    if (g.factor !== 1) {
      this.commit();
      this.scaleStatus(g.factor);
    }
    return;
  }
  if (g.mode === 'rotate') {
    const moved = [...g.start].some(([id, q]) => {
      const a = this.mol.atoms.get(id);
      return !!a && (Math.abs(a.x - q.x) > 1e-9 || Math.abs(a.y - q.y) > 1e-9 || Math.abs((a.z ?? 0) - q.z) > 1e-9);
    });
    if (moved) this.commit();
    this.cb.onStatus?.('');
    return;
  }
  if (g.mode === 'partial' || g.mode === 'part' || g.mode === 'fillScale') {
    if (g.moved) this.commit();
    return;
  }
  if (g.mode === 'drag') {
    if (g.moved) this.commit();
    else if (g.editText !== undefined) this.openTextMenu(g.editText, e.clientX, e.clientY);
    else if (g.editArrow !== undefined) this.openArrowMenu(g.editArrow, e.clientX, e.clientY);
    return;
  }
  if (g.mode === 'shape') {
    const sh = this.newShape(g.start, p, g.square);
    if (!sh) return this.renderOverlay();
    const made = this.mol.addShape(sh.kind, sh.x1, sh.y1, sh.x2, sh.y2);
    this.commit();
    this.setHover({ type: 'shape', id: made.id, part: 'body' });
    this.cb.onStatus?.(`${SHAPE_NAMES[made.kind]} added · right-click for dashed outline and fill, drag the corner to resize`);
    return;
  }
  if (g.mode === 'arrowEnd' || g.mode === 'curveBend' || g.mode === 'shapeEnd') {
    if (g.moved) this.commit();
    return;
  }
  if (g.mode === 'arrowPoint') {
    if (g.moved) {
      this.commit();
      this.cb.onStatus?.('Arrow bent · drag the point to shape it, Ctrl+drag (⌘ on a Mac) for its tangent, double-click the point to remove it');
    } else if (g.index === undefined) {
      if (this.tool === 'arrow' || this.tool === 'text') this.openArrowMenu(g.id, g.client.x, g.client.y);
      else {
        // A click on a bent arrow selects it (drag the selection to move it).
        if (!e.shiftKey) this.clearSelections();
        this.arrowSelection.add(g.id);
        this.renderOverlay();
        this.emitChange();
      }
    }
    return;
  }
  if (g.mode === 'curveEnd') {
    const c = this.mol.curves.get(g.id);
    if (!c) return;
    if (!g.moved) {
      if (g.end === 'head') c.to = g.orig;
      else c.from = g.orig;
      return;
    }
    if (g.end === 'head') c.to = this.curveAnchor(p, c.from);
    else c.from = this.curveAnchor(p, c.to);
    this.commit();
    return;
  }
  if (g.mode === 'curve') {
    if (dist(g.start, p) < 0.3) {
      this.cb.onStatus?.('Curved arrow: drag from the electrons (an atom with its lone pair, or a bond) to where they go (an atom or a bond)');
      this.renderOverlay();
      return;
    }
    const c = this.mol.addCurve(this.curveKind, g.from, this.curveAnchor(p, g.from));
    this.commit();
    this.setHover({ type: 'curve', id: c.id, part: 'body' });
    this.cb.onStatus?.('Curved arrow added · drag it to bend it, drag its ends onto other atoms or bonds, right-click for kind and side');
    return;
  }
  if (g.mode === 'arrow') {
    const ar = this.newArrow(g.start, p, g.free) ?? { id: 0, ...this.arrowStyle, x1: g.start.x, y1: g.start.y, x2: g.start.x + 2.5, y2: g.start.y };
    const { kind, ...own } = this.arrowStyle;
    const made = this.mol.addArrow(ar.kind, ar.x1, ar.y1, ar.x2, ar.y2, own);
    this.commit();
    this.setHover({ type: 'arrow', id: made.id, part: 'body' });
    this.cb.onStatus?.(`${arrowName(made)} arrow added · click it (or right-click) to write the conditions above and below, drag its ends to change it`);
    return;
  }
  if (g.mode === 'pan') return;
  if (g.mode === 'select') {
    this.finishSelection(g.points, g.add);
    return;
  }
  if (g.mode === 'bracket') {
    this.finishBracket(g.start, g.end);
    return;
  }
  if (g.mode === 'erase') {
    if (g.changed) this.commit();
    this.setHover(this.hitTest(p));
    return;
  }
  if (g.mode === 'place') {
    this.ghost = null;
    this.linkHinted = false;
    const link = g.link;
    if (link && !this.placing && this.template.kind === 'ring') {
      this.applyRingLink(this.mol, link, g.shift);
      this.commit();
    } else this.click(g.start, g.shift, g.aim);
    this.renderOverlay();
    this.setHover(this.hitTest(p));
    if (e.pointerType === 'mouse') this.updateGhost();
    return;
  }
  const pts = g.points;
  const length = pts.reduce((s, q, i) => (i ? s + dist(pts[i - 1], q) : 0), 0);
  const tapped = length < 0.3 ? this.hitTest(pts[0]) : null;
  if (length < 0.3 && this.tool === 'draw' && this.template.kind === 'bond' && !this.placing && this.drawTap(tapped, e)) {
    // Handled: a click on an atom or bond selects it, a second click connects or edits.
  } else if (length < 0.3) this.click(pts[0], e.shiftKey && !this.shiftTurned);
  else if (this.tool === 'draw') {
    if (this.drawAnchor !== null) {
      this.drawAnchor = null;
      this.clearSelections();
    }
    applyStroke(this.mol, pts, this.bondTool, g.frozen);
    this.commit();
  }
  this.renderOverlay();
  this.setHover(this.hitTest(p));
  if (e.pointerType === 'mouse') this.updateGhost();
}

// ---------------------------------------------------------------- brackets

/** Bracket tool released: a dragged rectangle, or a tap on a structure to enclose it. */
export function finishBracket(this: Editor, a: Point, b: Point): void {
  let rect: [number, number, number, number] | null = null;
  if (Math.abs(b.x - a.x) > 0.25 && Math.abs(b.y - a.y) > 0.25) rect = [a.x, a.y, b.x, b.y];
  else {
    const h = this.hitTest(a);
    const start = h?.type === 'atom' ? h.id : h?.type === 'bond' ? this.mol.bonds.get(h.id)!.a : h?.type === 'haptic' ? this.mol.haptics.get(h.id)!.metal : null;
    if (start !== null) rect = this.enclosing(this.connected(start));
  }
  this.renderOverlay();
  if (!rect) return;
  this.mol.addBracket(this.bracketKind, ...rect);
  this.commit();
  this.cb.onStatus?.('Brackets added · right-click a bracket for charge (superscript) or n (subscript)');
}

/** All atoms connected to `id` by bonds or η bonds. */
export function connected(this: Editor, id: number): number[] {
  const seen = new Set([id]);
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    const next = [
      ...this.mol.neighbors(cur).map((x) => x.id),
      ...this.mol.hapticsOf(cur).flatMap((h) => [h.metal, ...h.atoms]),
      ...[...this.mol.haptics.values()].filter((h) => h.metal === cur).flatMap((h) => h.atoms),
    ];
    for (const n of next) if (!seen.has(n)) {
      seen.add(n);
      stack.push(n);
    }
  }
  return [...seen];
}

/** Rectangle around atoms with room for their labels. */
export function enclosing(this: Editor, ids: number[]): [number, number, number, number] {
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
  // Labels (H3N, PPh3...) by their drawn extent, bare vertices with a small margin.
  const ext = labelExtents(this.mol, this.style);
  const gap = 0.2;
  for (const id of ids) {
    const at = this.mol.atom(id);
    const e = ext.get(id) ?? { x1: at.x - 0.15, x2: at.x + 0.15, y1: at.y - 0.15, y2: at.y + 0.15 };
    x1 = Math.min(x1, e.x1 - gap);
    x2 = Math.max(x2, e.x2 + gap);
    y1 = Math.min(y1, e.y1 - gap);
    y2 = Math.max(y2, e.y2 + gap);
  }
  return [x1, y1, x2, y2];
}
