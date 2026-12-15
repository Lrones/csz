/** Editor: two-finger pinch and press-and-hold rotation (2D and pseudo-3D). */
import { applyStereo, dragRotation, placeAtoms, rotateAbout, startDepths, stereoStart, type Point3 } from './rotate3d';
import type { Point } from '../model/molecule';
import { ROTATE_DEAD_PX, ROTATE_SNAP_PX, ROTATE_STEP } from './editor-shared';
import type { Editor } from './editor';

/** A second finger turns whatever the first one started into pan + pinch zoom. */
export function startPinch(this: Editor): void {
  window.clearTimeout(this.longPress?.timer);
  this.longPress = null;
  window.clearTimeout(this.rotateHold?.timer);
  this.rotateHold = null;
  const g = this.gesture;
  // Undo what the first finger did so far: the two-finger gesture only changes the view.
  if (g?.mode === 'drag' && g.moved) {
    for (const id of g.atoms) {
      const a = this.mol.atoms.get(id);
      if (a && g.origin) [a.x, a.y] = [g.origin.x, g.origin.y];
      else if (a) {
        a.x -= g.last.x - g.start.x;
        a.y -= g.last.y - g.start.y;
      }
    }
  } else if (g?.mode === 'rotate') {
    placeAtoms(this.mol, g.start);
    applyStereo(this.mol, g.stereo, 1);
    this.cb.onStatus?.('');
  } else if (g?.mode === 'erase' && g.changed) this.commit();
  this.preview = null;
  this.badge.hidden = true;
  this.wheelEl.hidden = true;
  const [a, b] = [...this.touches.values()];
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  this.gesture = { mode: 'pinch', anchor: this.screenToModel(mid), dist0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), s0: this.view.s };
  this.setHover(null);
  this.render();
}

/** Keeps the model point that was under the fingers' midpoint under the new midpoint. */
export function updatePinch(this: Editor): void {
  const g = this.gesture;
  if (g?.mode !== 'pinch') return;
  const [a, b] = [...this.touches.values()];
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const s = Math.max(8, Math.min(200, (g.s0 * Math.hypot(a.x - b.x, a.y - b.y)) / g.dist0));
  const r = this.svg.getBoundingClientRect();
  this.view = { s, ox: g.anchor.x - (mid.x - r.left) / s, oy: g.anchor.y - (mid.y - r.top) / s };
  this.renderView();
}

export function screenToModel(this: Editor, q: { x: number; y: number }): Point {
  const r = this.svg.getBoundingClientRect();
  return { x: this.view.ox + (q.x - r.left) / this.view.s, y: this.view.oy + (q.y - r.top) / this.view.s };
}

// ---------------------------------------------------------------- rotate the selection

export function startRotate(this: Editor, pivot: Point): void {
  this.rotateHold = null;
  const g = this.gesture;
  if (g?.mode !== 'drag' || g.moved) return;
  window.clearTimeout(this.longPress?.timer);
  this.longPress = null;
  const ids = g.atoms.filter((id) => this.mol.atoms.has(id));
  const start = startDepths(this.mol, ids);
  this.gesture = {
    mode: 'rotate',
    pivot,
    start: new Map([...start].map(([id, q]) => [id, { ...q }])),
    orig: start,
    angle: 0,
    fine: 0,
    base: null,
    d3: null,
    normalZ: 1,
    normal: { x: 0, y: 0, z: 1 },
    stereo: stereoStart(this.mol, new Set(ids)),
    phased: false,
  };
  const r = this.svg.getBoundingClientRect();
  const wrap = this.svg.parentElement!.getBoundingClientRect();
  this.wheelEl.style.left = `${r.left - wrap.left + (pivot.x - this.view.ox) * this.view.s}px`;
  this.wheelEl.style.top = `${r.top - wrap.top + (pivot.y - this.view.oy) * this.view.s}px`;
  this.wheelEl.hidden = false;
  this.drawWheel();
  navigator.vibrate?.(10);
}

/** Current positions of a rotate gesture's atoms (with the depth of the current phase). */
export function rotatedPositions(this: Editor): Map<number, Point3> {
  const g = this.gesture;
  const out = new Map<number, Point3>();
  if (g?.mode !== 'rotate') return out;
  if (g.d3) {
    const t = g.d3.angle + (g.fine * Math.PI) / 180;
    for (const [id, o] of g.orig) out.set(id, rotateAbout(o, g.pivot, g.d3.axis, t));
    return out;
  }
  const t = ((g.angle + g.fine) * Math.PI) / 180;
  const [c, s] = [Math.cos(t), Math.sin(t)];
  for (const [id, o] of g.orig) {
    const x = o.x - g.pivot.x;
    const y = o.y - g.pivot.y;
    out.set(id, { x: g.pivot.x + x * c - y * s, y: g.pivot.y + x * s + y * c, z: o.z });
  }
  return out;
}

/** Ends the current phase: the turned positions become the start of the next one. */
export function bakeRotate(this: Editor): void {
  const g = this.gesture;
  if (g?.mode !== 'rotate') return;
  g.orig = this.rotatedPositions();
  if (g.d3) {
    g.phased = true;
    g.normal = rotateAbout(g.normal, { x: 0, y: 0 }, g.d3.axis, g.d3.angle + (g.fine * Math.PI) / 180);
    g.normalZ = g.normal.z;
  }
  g.angle = 0;
  g.fine = 0;
  g.base = null;
  g.d3 = null;
}

/**
 * Angle from the pointer: clockwise from 12 o'clock; inside the inner ring it snaps to 15°.
 * With Shift held: pseudo-3D rotation about an axis in the plane, across the pointer's drag.
 */
export function updateRotate(this: Editor, p: Point, shift = false, screen?: Point): void {
  const g = this.gesture;
  if (g?.mode !== 'rotate') return;
  if (shift && screen) {
    if (!g.d3) {
      this.bakeRotate();
      g.d3 = { from: screen, axis: { x: 0, y: 1 }, angle: 0 };
    }
    const r = dragRotation(screen.x - g.d3.from.x, screen.y - g.d3.from.y);
    // Steps of 15° unless the pointer is far out (like the outer ring of the 2D wheel).
    const deg = (r.angle * 180) / Math.PI;
    const snapped = deg < 180 ? Math.round(deg / ROTATE_STEP) * ROTATE_STEP : deg;
    g.d3.axis = r.axis;
    g.d3.angle = (snapped * Math.PI) / 180;
    this.applyRotate();
    return;
  }
  if (g.d3) this.bakeRotate();
  const dx = p.x - g.pivot.x;
  const dy = p.y - g.pivot.y;
  const px = Math.hypot(dx, dy) * this.view.s;
  if (px < ROTATE_DEAD_PX) return;
  let a = (Math.atan2(dx, -dy) * 180) / Math.PI;
  // After a 3D phase the turn starts from where the pointer is now.
  if (g.base === null) g.base = g.phased ? a : 0;
  a -= g.base;
  if (px < ROTATE_SNAP_PX) a = Math.round(a / ROTATE_STEP) * ROTATE_STEP;
  g.angle = a;
  if (px < ROTATE_SNAP_PX) g.fine = 0;
  this.applyRotate();
}

export function applyRotate(this: Editor): void {
  const g = this.gesture;
  if (g?.mode !== 'rotate') return;
  const pos = this.rotatedPositions();
  placeAtoms(this.mol, pos);
  const normal = g.d3 ? rotateAbout(g.normal, { x: 0, y: 0 }, g.d3.axis, g.d3.angle + (g.fine * Math.PI) / 180) : g.normal;
  applyStereo(this.mol, g.stereo, normal.z);
  this.drawWheel();
  this.render();
  if (g.d3) {
    let deg = Math.round(((g.d3.angle * 180) / Math.PI + g.fine) * 10) / 10;
    deg = Math.round((((deg % 360) + 540) % 360 - 180) * 10) / 10;
    const ax = Math.abs(g.d3.axis.x) < 1e-6 ? 'vertical axis' : Math.abs(g.d3.axis.y) < 1e-6 ? 'horizontal axis' : 'tilted axis';
    this.cb.onStatus?.(`3D rotate ${deg > 0 ? '+' : ''}${deg}° about the ${ax} · 15° steps, mouse wheel ±1° · release Shift to turn in the plane`);
    return;
  }
  let deg = Math.round((g.angle + g.fine) * 10) / 10;
  deg = Math.round((((deg % 360) + 540) % 360 - 180) * 10) / 10;
  this.cb.onStatus?.(`Rotate ${deg > 0 ? '+' : ''}${deg}° · inner ring snaps to ${ROTATE_STEP}°, outside free, mouse wheel ±1° · hold Shift: 3D rotation`);
}
