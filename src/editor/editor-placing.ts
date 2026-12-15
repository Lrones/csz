/** Editor: placing atoms, bonds, rings and templates (clicks, ghost preview, attachment angle) and editing atoms by key. */
import { relieveCrowding } from '../model/layout';
import { alignBond } from './nudge';
import { newAtomHCount } from '../model/chemistry';
import { abbreviation, attachmentElement } from '../model/abbreviations';
import { Molecule, dist, type Bond, type BondOrder, type Point } from '../model/molecule';
import { PART_ANGLE, cumulatedCarbon, doubleBondPlacement } from '../render/render';
import { LINK_DRAG, attachStep, placeBond, placeLinkedRing, placePart, placeRing, placeRingToAtom, ringRadius, type Aim, type PlaceHit } from './place';
import { removeBondTidy } from './erase';
import { applyBondTool, cycleDoubleBondPosition, combineDativeWedge, type BondTool } from './sketch';
import type { RingLink, Hover } from './editor-shared';
import type { Editor } from './editor';

export function alignBondTo(this: Editor, id: number, whole: boolean, turn: 0 | 1 | -1): void {
  if (alignBond(this.mol, id, this.style.snapAngle, whole, turn, this.selection)) this.commit();
}

export function onWheel(this: Editor, e: WheelEvent): void {
  e.preventDefault();
  if (this.gesture?.mode === 'rotate') {
    // Fine adjustment while rotating: one degree per wheel step.
    this.gesture.fine += e.deltaY < 0 ? 1 : -1;
    this.applyRotate();
    return;
  }
  if (e.shiftKey && this.aimable(this.hover)) {
    // Shift + wheel turns the attachment angle (ring, bond, template) in 30° steps.
    this.wheelTurn += e.deltaY || e.deltaX; // shift + wheel scrolls sideways in some browsers
    if (Math.abs(this.wheelTurn) >= 40) {
      this.shiftTurned = true;
      this.turnAttachment(this.wheelTurn > 0 ? 1 : -1);
      this.wheelTurn = 0;
    }
    return;
  }
  if (this.tool === 'align' && this.hover?.type === 'bond') {
    // Snap to grid tool over a bond: each wheel step turns it to the next grid angle (shift: the whole structure).
    const d = e.deltaY || e.deltaX; // shift + wheel scrolls sideways in some browsers
    if (d) this.alignBondTo(this.hover.id, e.shiftKey, d > 0 ? 1 : -1);
    return;
  }
  const p = this.toModel(e);
  const factor = Math.exp(-e.deltaY * 0.0015);
  const s = Math.max(8, Math.min(400, this.view.s * factor));
  const r = this.svg.getBoundingClientRect();
  this.view = { s, ox: p.x - (e.clientX - r.left) / s, oy: p.y - (e.clientY - r.top) / s };
  this.renderView();
}

// ---------------------------------------------------------------- placing and ghost preview

/** Atom or bond under a click, as placing sees it. */
export function placeHit(this: Editor, h: Hover): PlaceHit {
  return h?.type === 'atom' || h?.type === 'bond' ? { type: h.type, id: h.id } : null;
}

/** Ends placing a template and resets the attachment angle (another tool or template was chosen). */
export function resetPlacing(this: Editor): void {
  const had = !!this.placing || !!this.ghost;
  const was = this.placing;
  this.placing = null;
  this.attachAngle = 0;
  this.attachFlip = false;
  this.ghost = null;
  if (had && this.overlayLayer) this.renderOverlay();
  if (was) this.cb?.onPlacing?.(null);
}

/**
 * Makes the browser set the mouse pointer again. After the browser's own context menu (Chrome
 * on Windows) the pointer stays the white arrow over the drawing: Chrome believes the
 * crosshair is still set and does not set it again until another window is activated. A short
 * change of the cursor type forces it.
 */
export function refreshCursor(this: Editor): void {
  this.svg.style.cursor = 'default';
  requestAnimationFrame(() => requestAnimationFrame(() => (this.svg.style.cursor = '')));
}

/**
 * Starts placing a template: it follows the pointer as a ghost and a click (or tap) puts it
 * there; Shift + wheel or Tab turns it. `key` names it: arming the same template again
 * returns false (the caller then inserts it next to the drawing instead).
 */
export function armTemplate(this: Editor, part: Molecule, key: string): boolean {
  if (this.placing?.key === key) {
    this.resetPlacing();
    return false;
  }
  this.tool = 'draw';
  this.placing = { part, key };
  this.cb.onPlacing?.(key);
  this.cb.onStatus?.('Click (or tap) where the template goes · Shift + wheel or Tab turns it · drag to aim it · Esc stops');
  this.updateGhost();
  return true;
}

/** Whether a click at the pointer would place something that has a direction (ring, bond, template). */
export function aimable(this: Editor, h: Hover): boolean {
  if (this.tool !== 'draw') return false;
  if (this.placing) return true;
  const t = this.template;
  if (t.kind === 'ring') return !h || h.type === 'atom' || h.type === 'bond';
  if (t.kind === 'bond') return !h || h.type === 'atom';
  return false;
}

/** The attachment chosen with Shift + wheel or Tab, for a click at the pointer. */
export function currentAim(this: Editor): Aim {
  return { angle: this.attachAngle, flip: this.attachFlip, grid: attachStep(this.zoom) };
}

/**
 * Turns the attachment by one step forwards or back (wheel with Shift, Tab): the angle in
 * steps that get finer when zoomed in (30°, 15°, 5°), or the side of a ring fused onto a bond.
 * Positions where a click would add nothing new (every atom already there) are skipped.
 */
export function turnAttachment(this: Editor, dir: 1 | -1): void {
  const p = this.pointer;
  const hit = this.placeHit(this.hover);
  const sideOnly = this.template.kind === 'ring' && hit?.type === 'bond' && !this.placing;
  const step = attachStep(this.zoom);
  const tries = sideOnly ? 1 : Math.round((2 * Math.PI) / step);
  let found = false;
  for (let k = 1; k <= tries; k++) {
    const aim: Aim = sideOnly ? { flip: !this.attachFlip } : { angle: this.attachAngle + dir * k * step, flip: this.attachFlip };
    const sim = p ? this.simulate(p, hit, aim, false) : null;
    if (!p || (sim && sim.newAtoms > 0)) {
      if (sideOnly) this.attachFlip = !this.attachFlip;
      else this.attachAngle += dir * k * step;
      found = true;
      break;
    }
  }
  this.updateGhost();
  if (!found) {
    this.cb.onStatus?.(sideOnly ? 'The other side is taken: nothing new would be drawn there' : 'Every other direction is taken: nothing new would be drawn there');
    return;
  }
  const deg = Math.round(((((this.attachAngle * 180) / Math.PI) % 360) + 540) % 360) - 180;
  const what = sideOnly ? (this.attachFlip ? 'other side' : 'usual side') : `${deg > 0 ? '+' : ''}${deg}°`;
  this.cb.onStatus?.(`Attachment: ${what} · Shift + wheel or Tab turns further (${Math.round((step * 180) / Math.PI)}° steps, finer when zoomed in), taken places are skipped, click to place`);
}

/** What a click would add, made on a copy of the drawing (for the ghost and for skipping taken places). */
export function simulate(this: Editor, p: Point, hit: PlaceHit, aim: Aim, shift: boolean, link?: RingLink): { mol: Molecule; firstNew: number; newAtoms: number } | null {
  const copy = this.mol.clone();
  const firstNew = copy.newId();
  const t = this.template;
  if (link && !this.placing && t.kind === 'ring') {
    if (!this.applyRingLink(copy, link, shift)) return null;
  } else if (this.placing) placePart(copy, this.placing.part, p, aim);
  else if (t.kind === 'ring') placeRing(copy, t.n, t.aromatic !== shift, hit, p, aim);
  else if (t.kind === 'bond' && hit?.type === 'atom') placeBond(copy, hit.id, p, this.bondTool, aim);
  else return null;
  if (copy.newId() <= firstNew + 1) return null;
  let newAtoms = 0;
  for (const id of copy.atoms.keys()) if (id >= firstNew) newAtoms++;
  return { mol: copy, firstNew, newAtoms };
}

/**
 * The ghost: what a click at the pointer (or the placing gesture) would add, made on a copy of
 * the drawing. Shown for rings, templates and bonds from an atom (not for elements).
 */
export function updateGhost(this: Editor, place?: { at: Point; hit: PlaceHit; aim: Aim; shift: boolean; link?: RingLink }): void {
  const had = !!this.ghost;
  this.ghost = null;
  const p = place?.at ?? this.pointer;
  const show = this.ghostPreview || !!place;
  if (show && p && this.tool === 'draw' && (place || this.aimable(this.hover))) {
    const sim = this.simulate(p, place ? place.hit : this.placeHit(this.hover), place?.aim ?? this.currentAim(), place?.shift ?? false, place?.link);
    if (sim) this.ghost = { mol: sim.mol, firstNew: sim.firstNew };
  }
  if (had || this.ghost) this.renderOverlay();
}

/** Sets the element of an atom (tap on an atom with a finger or pen, then an element). */
export function applyElementTo(this: Editor, id: number, el: string): void {
  if (!this.mol.atoms.has(id)) return;
  if (el !== 'C' || !this.toggleCarbonLabel(id)) this.setElement(id, el);
  this.cb.onElementUsed?.(el, false);
  this.commit();
}

/** Adds a bond at an atom in its best free direction, as a click with the bond tool does. */
export function extendAtom(this: Editor, id: number): void {
  if (!this.mol.atoms.has(id)) return;
  placeBond(this.mol, id, this.mol.atom(id), this.bondTool);
  this.commit();
}

// ---------------------------------------------------------------- clicks

/**
 * A click with the current tool; `shift`: with a ring template, the other ring type. `aim`:
 * the attachment angle (default: the steps chosen with Shift + wheel or Tab).
 */
export function click(this: Editor, p: Point, shift = false, aim: Aim = this.currentAim()): void {
  const h = this.hitTest(p);
  if (this.tool === 'erase') {
    if (h) this.deleteItem(h);
    return;
  }
  if (this.tool !== 'draw') return;
  if (this.placing) {
    // A template being placed: its centre goes where the click is.
    const ids = placePart(this.mol, this.placing.part, p, aim);
    relieveCrowding(this.mol, ids, undefined, 30, true);
    this.commit();
    this.cb.onStatus?.('Template placed · click again for another, Esc to stop');
    return;
  }
  const t = this.template;
  if (t.kind === 'element') {
    if (h?.type === 'atom') {
      if (t.el !== 'C' || !this.toggleCarbonLabel(h.id)) this.setElement(h.id, t.el);
    } else if (!h) this.mol.addAtom(t.el, p.x, p.y);
    if (!h || h.type === 'atom') this.cb.onElementUsed?.(t.el, false);
    this.commit();
    return;
  }
  if (t.kind === 'ring') {
    // Shift + click places the type that is not chosen (saturated ↔ unsaturated).
    placeRing(this.mol, t.n, t.aromatic !== shift, this.placeHit(h), p, aim);
    this.commit();
    return;
  }
  if (h?.type === 'atom') {
    placeBond(this.mol, h.id, p, this.bondTool, aim);
  } else if (h?.type === 'bond') {
    const b = this.mol.bonds.get(h.id)!;
    const stereoTool = this.bondTool === 'single' || this.bondTool === 'wedge' || this.bondTool === 'hash';
    if (this.bondTool === 'bold' && b.kind === 'covalent') {
      // Bold tool (Leon 2026-12-15): a normal bond turns bold with its order (single, double,
      // triple); on a bold bond it cycles the order like the normal tool, staying bold.
      if (b.stereo === 'bold') b.order = ((b.order % 3) + 1) as BondOrder;
      b.stereo = 'bold';
      b.position = undefined;
    } else if ((b.stereo === 'bold' || b.stereo === 'wavy') && this.bondTool === 'single') {
      // The normal bond tool turns a bold or wavy bond back into a normal one (order kept).
      b.stereo = 'none';
    } else if (b.stereo !== 'none' && stereoTool) {
      // Clicking a wedge or hashed wedge flips its direction and keeps its style.
      [b.a, b.b] = [b.b, b.a];
    } else if (this.bondTool === 'single') {
      b.stereo = 'none';
      b.kind = 'covalent';
      b.order = ((b.order % 3) + 1) as BondOrder;
      b.position = undefined;
    } else if (this.bondTool === 'double' && b.order === 2 && b.kind === 'covalent' && b.stereo === 'none') {
      cycleDoubleBondPosition(b, doubleBondPlacement(this.mol, b));
    } else this.applyBondKey(h.id, this.bondTool);
  } else if (h?.type === 'haptic') {
    return;
  } else {
    placeBond(this.mol, null, p, this.bondTool, aim);
  }
  this.commit();
}

/**
 * Draw tool, a click without movement (Leon 2026-12-14): on an atom it selects it. A click on
 * another atom while one atom is selected bonds the two directly; a second click on the selected
 * atom adds a bond in its best free direction (the old click). A click on a bond changes it with
 * the current bond tool, as before (Leon 2026-12-15). On a touch screen the element bubble
 * appears for a selected atom. Returns false when the click is for the old behaviour (an empty
 * spot: a new bond).
 */
export function drawTap(this: Editor, h: Hover, e: PointerEvent): boolean {
  const anchor = this.drawAnchor;
  this.drawAnchor = null;
  if (h?.type !== 'atom' && h?.type !== 'bond') {
    if (this.anySelected()) this.clearSelections();
    return false;
  }
  if (h.type === 'bond') {
    // A click on a bond changes it with the current bond tool, as before (Leon 2026-12-15:
    // with every bond tool a single click, no double click).
    const b = this.mol.bonds.get(h.id)!;
    if (this.anySelected()) this.clearSelections();
    this.click({ x: (this.mol.atom(b.a).x + this.mol.atom(b.b).x) / 2, y: (this.mol.atom(b.a).y + this.mol.atom(b.b).y) / 2 });
    return true;
  }
  const id = h.id;
  const only = this.selection.size === 1 && anchor !== null && this.selection.has(anchor) ? anchor : null;
  if (only !== null && only !== id && this.mol.atoms.has(only)) {
    // Second atom: a direct bond between the two (an existing bond is only selected).
    const existing = this.mol.bondBetween(only, id);
    this.clearSelections();
    if (existing) {
      this.selectBond(existing);
      this.renderOverlay();
      this.emitChange();
      this.cb.onStatus?.('These atoms are bonded already · bond selected');
      return true;
    }
    applyBondTool(this.mol.addBond(only, id), this.bondTool);
    this.commit();
    this.cb.onStatus?.('Bond drawn between the two atoms');
    return true;
  }
  if (only === id) {
    // The selected atom again: a bond in its best free direction (as a click did before).
    this.clearSelections();
    placeBond(this.mol, id, this.mol.atom(id), this.bondTool, this.currentAim());
    this.commit();
    return true;
  }
  this.clearSelections();
  this.selection.add(id);
  this.drawAnchor = id;
  this.renderOverlay();
  this.emitChange();
  this.cb.onStatus?.('Atom selected · click another atom to bond them, click it again to add a bond · type an element · Esc deselects');
  if (e.pointerType !== 'mouse') this.cb.onAtomTap?.(id, e.clientX, e.clientY);
  return true;
}

export function selectBond(this: Editor, b: Bond): void {
  this.clearSelections();
  this.selection.add(b.a);
  this.selection.add(b.b);
  this.renderOverlay();
  this.emitChange();
}

/**
 * Ring tool, while dragging (Leon 2026-12-15): from an atom further than LINK_DRAG bond
 * lengths, the ring is bonded to the atom (instead of aimed on it); from an empty spot onto an
 * atom, the ring stays at the press and is bonded to that atom. Short drags still aim the ring
 * as before (M4 on tablets: the press shows the ghost, a drag aims, the release sets it).
 */
export function ringLink(this: Editor, g: { start: Point; hit: PlaceHit }, p: Point): RingLink | undefined {
  if (this.placing || this.template.kind !== 'ring') return undefined;
  if (g.hit?.type === 'atom') {
    const a = this.mol.atom(g.hit.id);
    return dist(a, p) > LINK_DRAG ? { kind: 'from', atom: a.id, to: p } : undefined;
  }
  if (g.hit) return undefined;
  const h = this.hitTest(p);
  if (h?.type !== 'atom' || dist(g.start, this.mol.atom(h.id)) < ringRadius(this.template.n) + 0.5) return undefined;
  return { kind: 'to', atom: h.id, center: g.start };
}

export function applyRingLink(this: Editor, mol: Molecule, link: RingLink, shift: boolean): boolean {
  const t = this.template;
  if (t.kind !== 'ring' || !mol.atoms.has(link.atom)) return false;
  const unsat = t.aromatic !== shift;
  if (link.kind === 'from') {
    placeLinkedRing(mol, t.n, unsat, link.atom, link.to, attachStep(this.zoom));
    return true;
  }
  return !!placeRingToAtom(mol, t.n, unsat, link.center, link.atom);
}

/** Applies a bond type; applying the same stereo/dative type again flips its direction. */
export function applyBondKey(this: Editor, id: number, tool: BondTool): void {
  const b = this.mol.bonds.get(id)!;
  const same =
    (tool === 'wedge' && b.stereo === 'wedge') || (tool === 'hash' && b.stereo === 'hash') || (tool === 'dative' && b.kind === 'dative');
  const sameDativeWedge = b.kind === 'dative' && (tool === 'dative' || tool === b.stereo);
  if (same || sameDativeWedge) [b.a, b.b] = [b.b, b.a];
  else if (!combineDativeWedge(b, tool)) applyBondTool(b, tool);
}

export function setElement(this: Editor, id: number, el: string): void {
  const a = this.mol.atom(id);
  a.el = el;
  a.abbr = undefined;
  a.collapsed = undefined;
  a.expandedFrom = undefined;
  a.showLabel = undefined;
  // Automatic H, or none where Settings → Auto H is off for this kind of atom.
  a.hCount = newAtomHCount(el);
  if (a.isotope) a.isotope = undefined;
}

/**
 * "C" on a carbon: a bare skeletal vertex gets its explicit label with hydrogens (CH3,
 * CH2...), a labelled one goes back to the skeletal vertex. Returns false for other atoms.
 */
export function toggleCarbonLabel(this: Editor, id: number): boolean {
  const a = this.mol.atom(id);
  if (a.el !== 'C' || a.abbr || a.charge || a.isotope || a.hCount !== undefined) return false;
  if (!this.mol.bondsOf(id).length && !this.mol.hapticsOf(id).length) return false;
  // Flip what is shown; store nothing when that equals the automatic choice.
  const auto = cumulatedCarbon(this.mol, a);
  const shown = a.showLabel ?? auto;
  a.showLabel = !shown === auto ? undefined : !shown;
  return true;
}

/** Sets an element symbol or a group abbreviation (the atom becomes the group's attachment atom). */
export function setLabel(this: Editor, id: number, label: string, abbr: boolean): void {
  if (!abbr) return this.setElement(id, label);
  const group = abbreviation(label)!;
  this.setElement(id, attachmentElement(group));
  const a = this.mol.atom(id);
  a.abbr = group.label;
  a.charge = 0;
  a.partial = undefined;
}

/** Live redraw while erasing; the undo step is recorded once when the button is released. */
export function afterErase(this: Editor): void {
  this.hover = null;
  this.render();
}

export function deleteItem(this: Editor, h: NonNullable<Hover>): void {
  if (h.type === 'atom') this.mol.removeAtom(h.id);
  else if (h.type === 'bond') removeBondTidy(this.mol, h.id);
  else if (h.type === 'bracket') this.mol.brackets.delete(h.id);
  else if (h.type === 'text') this.mol.texts.delete(h.id);
  else if (h.type === 'arrow') this.mol.arrows.delete(h.id);
  else if (h.type === 'curve') this.mol.curves.delete(h.id);
  else if (h.type === 'shape') this.mol.shapes.delete(h.id);
  else if (h.type === 'fill') this.mol.ringFills.delete(h.id);
  else if (h.type === 'part') {
    const a = this.mol.atoms.get(h.id);
    if (a) a[PART_ANGLE[h.part]] = undefined;
  } else if (h.type === 'partial') {
    const a = this.mol.atoms.get(h.id);
    if (a) [a.partial, a.partialAngle] = [undefined, undefined];
  } else this.mol.removeHaptic(h.id);
  this.hover = null;
  this.commit();
}

// ---------------------------------------------------------------- keyboard
