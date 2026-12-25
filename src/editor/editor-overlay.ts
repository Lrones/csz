/** Editor: hover and selection marks, previews and handles drawn over the drawing (no structure). */
import { ringFillHandle, dist, type Arrow, type Bracket, type Point, type TextBox } from '../model/molecule';
import { labelPartPositions, bracketSvg, hasLabel, renderBody, bondSplitPoints } from '../render/render';
import { arrowControls, arrowExtent, bendHandle, arrowShapeSvg } from '../render/arrows';
import { radiusHandle, shapeSvg } from '../render/shapes';
import { selectGroup, type SelectionSets } from './groups';
import { selectionBox } from './align';
import { bezierAt, curveGeometry, curveSvg } from '../render/curves';
import { ROTATE_SNAP_PX, ROTATE_OUTER_PX, ROTATE_STEP } from './editor-shared';
import type { Editor } from './editor';

/** Colour-change points of the marked bonds, worked out again only when they can have moved. */
const splitCache = new WeakMap<Editor, { key: string; splits: Map<number, { x: number; y: number }> }>();
function cutSplits(ed: Editor): Map<number, { x: number; y: number }> {
  const o = ed.renderOptions();
  const parts: string[] = [JSON.stringify([o.style, o.colors, o.bondGradient, o.endGradient, o.bondColoring, o.dativeArrows])];
  for (const id of ed.cutMarks) {
    const b = ed.mol.bonds.get(id);
    if (!b) continue;
    parts.push(JSON.stringify(b));
    for (const a of [ed.mol.atoms.get(b.a), ed.mol.atoms.get(b.b)]) parts.push(JSON.stringify(a));
  }
  parts.push(String(ed.mol.bonds.size));
  const key = parts.join('|');
  const hit = splitCache.get(ed);
  if (hit && hit.key === key) return hit.splits;
  const splits = bondSplitPoints(ed.mol, o, ed.cutMarks);
  splitCache.set(ed, { key, splits });
  return splits;
}

export function renderOverlay(this: Editor): void {
  const bl = this.style.bondLength;
  const lw = this.style.lineWidth;
  let under = '';
  // A label highlight is opaque and would hide marks drawn under the drawing, so hover and
  // selection marks of highlighted atoms go on top, translucent.
  let marksOver = '';
  const h = this.hover;
  // The size handle of the ring fill under the pointer (or being dragged).
  const fillId = this.gesture?.mode === 'fillScale' ? this.gesture.id : h?.type === 'fill' ? h.id : this.fillNear;
  const fill = fillId !== null ? this.mol.ringFills.get(fillId) : undefined;
  if (fill && fill.atoms.every((id) => this.mol.atoms.has(id))) {
    const q = ringFillHandle(this.mol, fill);
    const hot = h?.type === 'fill' || this.gesture?.mode === 'fillScale';
    marksOver += `<circle cx="${q.x * bl}" cy="${q.y * bl}" r="${(hot ? 0.07 : 0.05) * bl}" fill="#fff" stroke="#2563eb" stroke-width="0.9"/>`;
  }
  if (h?.type === 'atom' && this.mol.atoms.has(h.id)) {
    const a = this.mol.atom(h.id);
    if (a.highlight) marksOver += `<circle cx="${a.x * bl}" cy="${a.y * bl}" r="${0.3 * bl}" fill="#2563eb" fill-opacity="0.28"/>`;
    else under = `<circle cx="${a.x * bl}" cy="${a.y * bl}" r="${0.3 * bl}" fill="#dbe6fe"/>`;
  } else if (h?.type === 'bond' && this.mol.bonds.has(h.id)) {
    const b = this.mol.bonds.get(h.id)!;
    const p = this.mol.atom(b.a);
    const q = this.mol.atom(b.b);
    const mark = `<line x1="${p.x * bl}" y1="${p.y * bl}" x2="${q.x * bl}" y2="${q.y * bl}" stroke-width="${0.3 * bl}" stroke-linecap="round"`;
    if (b.highlight) marksOver += `${mark} stroke="#2563eb" stroke-opacity="0.28"/>`;
    else under = `${mark} stroke="#dbe6fe"/>`;
  } else if (h?.type === 'haptic' && this.mol.haptics.has(h.id)) {
    const hp = this.mol.haptics.get(h.id)!;
    const m = this.mol.atom(hp.metal);
    const c = this.mol.centroid(hp.atoms);
    under = `<line x1="${m.x * bl}" y1="${m.y * bl}" x2="${c.x * bl}" y2="${c.y * bl}" stroke="#dbe6fe" stroke-width="${0.25 * bl}" stroke-linecap="round"/>`;
  } else if (h?.type === 'bracket' && this.mol.brackets.has(h.id)) {
    const br = this.mol.brackets.get(h.id)!;
    const line = (x: number) => `<line x1="${x * bl}" y1="${br.y1 * bl}" x2="${x * bl}" y2="${br.y2 * bl}" stroke="#dbe6fe" stroke-width="${0.25 * bl}" stroke-linecap="round"/>`;
    under = line(br.x1) + line(br.x2);
  } else if (h?.type === 'text' && this.mol.texts.has(h.id)) {
    under = this.textRect(this.mol.texts.get(h.id)!, '#dbe6fe');
  } else if (h?.type === 'shape' && this.mol.shapes.has(h.id)) {
    const sh = this.mol.shapes.get(h.id)!;
    marksOver += `<g opacity="0.45" stroke-width="2">${shapeSvg({ ...sh, dashed: false }, { ...this.style, lineWidth: this.style.lineWidth * 3 }, '#60a5fa')}</g>`;
    if (h.part === 'corner' || h.part === 'start') {
      const [x, y] = h.part === 'corner' ? [sh.x2, sh.y2] : [sh.x1, sh.y1];
      marksOver += `<circle cx="${x * bl}" cy="${y * bl}" r="${0.12 * bl}" fill="#2563eb" fill-opacity="0.35"/>`;
    }
    // The corner radius handle of a rectangle.
    const rh = radiusHandle(sh);
    if (rh) marksOver += `<circle cx="${rh.x * bl}" cy="${rh.y * bl}" r="${(h.part === 'radius' ? 0.07 : 0.05) * bl}" fill="#fff" stroke="#2563eb" stroke-width="0.9"/>`;
  } else if (h?.type === 'fill') {
    // drawn below together with the handle of the fill under the pointer
  } else if (h?.type === 'curve' && this.mol.curves.has(h.id)) {
    const g = curveGeometry(this.mol, this.mol.curves.get(h.id)!);
    if (g) {
      const P = (q: Point) => `${q.x * bl} ${q.y * bl}`;
      under = `<path d="M${P(g.p0)}C${P(g.c1)} ${P(g.c2)} ${P(g.p3)}" fill="none" stroke="#dbe6fe" stroke-width="${0.22 * bl}" stroke-linecap="round"/>`;
      if (h.part !== 'body') {
        const q = h.part === 'head' ? g.p3 : g.p0;
        marksOver += `<circle cx="${q.x * bl}" cy="${q.y * bl}" r="${0.12 * bl}" fill="#2563eb" fill-opacity="0.3"/>`;
      } else {
        const q = bezierAt(g, 0.5);
        marksOver += `<circle cx="${q.x * bl}" cy="${q.y * bl}" r="${0.08 * bl}" fill="#2563eb" fill-opacity="0.35"/>`;
      }
    }
  } else if (h?.type === 'arrow' && this.mol.arrows.has(h.id)) {
    const ar = this.mol.arrows.get(h.id)!;
    under = this.arrowMark(ar, '#dbe6fe');
    // The end under the pointer, which a drag moves.
    if (h.part === 'head' || h.part === 'tail') {
      const [x, y] = h.part === 'head' ? [ar.x2, ar.y2] : [ar.x1, ar.y1];
      marksOver += `<circle cx="${x * bl}" cy="${y * bl}" r="${0.14 * bl}" fill="#2563eb" fill-opacity="0.3"/>`;
    }
    // The bend handle in the middle of a straight arrow.
    const bh = bendHandle(ar);
    if (bh) marksOver += `<circle cx="${bh.x * bl}" cy="${bh.y * bl}" r="${(h.part === 'bend' ? 0.075 : 0.055) * bl}" fill="#fff" stroke="#2563eb" stroke-width="1"/>`;
    marksOver += this.arrowPointMarks(ar, h.part === 'point' || h.part === 'handle' ? h.index : undefined);
  } else if (h?.type === 'part' && this.mol.atoms.has(h.id)) {
    const a = this.mol.atom(h.id);
    const q = labelPartPositions(this.mol, a, this.style).find((x) => x.part === h.part);
    // The path the part really takes round the symbol (not a circle: the symbol is wider than high).
    const path = this.partPath(a, h.part);
    if (q && path.length) {
      const d = path.map((pt, i) => `${i ? 'L' : 'M'}${(pt.x * bl).toFixed(2)} ${(pt.y * bl).toFixed(2)}`).join(' ') + ' Z';
      marksOver += `<path d="${d}" fill="none" stroke="#2563eb" stroke-opacity="0.35" stroke-width="${0.6}" stroke-dasharray="2 2"/>`;
    }
    if (q) marksOver += `<circle cx="${q.x * bl}" cy="${q.y * bl}" r="${this.style.fontSize * 0.6}" fill="#2563eb" fill-opacity="0.18"/>`;
  } else if (h?.type === 'partial' && this.mol.atoms.has(h.id)) {
    const a = this.mol.atom(h.id);
    const q = this.partialAt(a);
    const r = (this.style.fontSize * (hasLabel(this.mol, a) ? 1 : 0.9)) / bl;
    // The circle the partial charge moves on, and the charge itself.
    marksOver += `<circle cx="${a.x * bl}" cy="${a.y * bl}" r="${r * bl}" fill="none" stroke="#2563eb" stroke-opacity="0.35" stroke-width="${0.6}" stroke-dasharray="2 2"/>`;
    marksOver += `<circle cx="${q.x * bl}" cy="${q.y * bl}" r="${this.style.fontSize * 0.5}" fill="#2563eb" fill-opacity="0.18"/>`;
  }
  for (const id of [...this.selection]) if (!this.mol.atoms.has(id)) this.selection.delete(id);
  for (const id of [...this.textSelection]) if (!this.mol.texts.has(id)) this.textSelection.delete(id);
  for (const id of this.textSelection) under = this.textRect(this.mol.texts.get(id)!, '#bfdbfe') + under;
  for (const id of [...this.arrowSelection]) if (!this.mol.arrows.has(id)) this.arrowSelection.delete(id);
  for (const id of this.arrowSelection) {
    under = this.arrowMark(this.mol.arrows.get(id)!, '#bfdbfe') + under;
    if (!(h?.type === 'arrow' && h.id === id)) marksOver += this.arrowPointMarks(this.mol.arrows.get(id)!);
  }
  for (const id of [...this.curveSelection]) if (!this.mol.curves.has(id)) this.curveSelection.delete(id);
  for (const id of this.curveSelection) {
    const g = curveGeometry(this.mol, this.mol.curves.get(id)!);
    if (!g) continue;
    const P = (q: Point) => `${q.x * bl} ${q.y * bl}`;
    under = `<path d="M${P(g.p0)}C${P(g.c1)} ${P(g.c2)} ${P(g.p3)}" fill="none" stroke="#bfdbfe" stroke-width="${0.22 * bl}" stroke-linecap="round"/>` + under;
  }
  for (const id of [...this.shapeSelection]) if (!this.mol.shapes.has(id)) this.shapeSelection.delete(id);
  for (const id of this.shapeSelection)
    under += `<g opacity="0.8">${shapeSvg({ ...this.mol.shapes.get(id)!, dashed: false, fill: undefined }, { ...this.style, lineWidth: 0.2 * bl }, '#bfdbfe')}</g>`;
  if (this.selection.size) {
    let sel = '';
    for (const b of this.mol.bonds.values()) {
      if (!this.selection.has(b.a) || !this.selection.has(b.b)) continue;
      const p = this.mol.atom(b.a);
      const q = this.mol.atom(b.b);
      sel += `<line x1="${p.x * bl}" y1="${p.y * bl}" x2="${q.x * bl}" y2="${q.y * bl}" stroke="#bfdbfe" stroke-width="${0.26 * bl}" stroke-linecap="round"/>`;
    }
    for (const id of this.selection) {
      const a = this.mol.atom(id);
      if (a.highlight) marksOver += `<circle cx="${a.x * bl}" cy="${a.y * bl}" r="${0.2 * bl}" fill="#2563eb" fill-opacity="0.22"/>`;
      else sel += `<circle cx="${a.x * bl}" cy="${a.y * bl}" r="${0.2 * bl}" fill="#bfdbfe"/>`;
    }
    under = sel + under;
  }
  // Atoms and bonds a panel row points at (analysis, fragments, NMR signals): a background like
  // the selection's, in the amber of panel marks (Leon 2026-12-18).
  const pm = this.panelMarks;
  if (pm) {
    const MARK = '#fcd34d';
    const atoms = new Set(pm.atoms.filter((id) => this.mol.atoms.has(id)));
    const bonds = new Set(pm.bonds);
    for (const b of this.mol.bonds.values()) if (atoms.has(b.a) && atoms.has(b.b)) bonds.add(b.id);
    let mark = '';
    for (const id of bonds) {
      const b = this.mol.bonds.get(id);
      if (!b) continue;
      const p = this.mol.atom(b.a);
      const q = this.mol.atom(b.b);
      mark += `<line x1="${p.x * bl}" y1="${p.y * bl}" x2="${q.x * bl}" y2="${q.y * bl}" stroke="${MARK}" stroke-width="${0.26 * bl}" stroke-linecap="round" pointer-events="none"/>`;
    }
    for (const id of atoms) {
      const a = this.mol.atom(id);
      if (a.highlight) marksOver += `<circle cx="${a.x * bl}" cy="${a.y * bl}" r="${0.2 * bl}" fill="${MARK}" fill-opacity="0.45" pointer-events="none"/>`;
      else mark += `<circle cx="${a.x * bl}" cy="${a.y * bl}" r="${0.2 * bl}" fill="${MARK}" pointer-events="none"/>`;
    }
    under += mark;
  }
  this.underLayer.innerHTML = under;
  let over = marksOver;
  // The group under the pointer in the Arrange window: a light box round each of its objects.
  const pad = 0.15;
  for (const b of this.groupPreview)
    over += `<rect x="${(b.x1 - pad) * bl}" y="${(b.y1 - pad) * bl}" width="${(b.x2 - b.x1 + 2 * pad) * bl}" height="${(b.y2 - b.y1 + 2 * pad) * bl}" rx="${0.12 * bl}" fill="#2563eb" fill-opacity="0.07" stroke="#2563eb" stroke-opacity="0.45" stroke-width="${lw}" pointer-events="none"/>`;
  // An opened group: a dashed box round all of it.
  if (this.openGroup !== null) {
    const sets: SelectionSets = { atoms: new Set(), texts: new Set(), arrows: new Set(), shapes: new Set(), curves: new Set() };
    selectGroup(this.mol, sets, this.openGroup);
    const b = selectionBox(this.mol, this.style, { atoms: [...sets.atoms], arrows: sets.arrows, texts: sets.texts, shapes: sets.shapes, curves: sets.curves });
    if (!b) this.openGroup = null;
    else over += `<rect x="${(b.x1 - 0.25) * bl}" y="${(b.y1 - 0.25) * bl}" width="${(b.x2 - b.x1 + 0.5) * bl}" height="${(b.y2 - b.y1 + 0.5) * bl}" fill="none" stroke="#2563eb" stroke-opacity="0.55" stroke-width="${lw}" stroke-dasharray="${lw * 5} ${lw * 3}" pointer-events="none"/>`;
  }
  // Scale handle: a dashed box round the selection while scaling, a small square at its corner.
  const scaleAt = this.scaleHandle();
  if (scaleAt) {
    const hot = h?.type === 'scale' || this.gesture?.mode === 'scale';
    const r = (hot ? 0.085 : 0.065) * bl;
    if (this.gesture?.mode === 'scale') {
      const b = this.selectionBox();
      if (b) over += `<rect x="${b.x1 * bl}" y="${b.y1 * bl}" width="${(b.x2 - b.x1) * bl}" height="${(b.y2 - b.y1) * bl}" fill="none" stroke="#2563eb" stroke-opacity="0.5" stroke-width="${lw}" stroke-dasharray="${lw * 4} ${lw * 3}"/>`;
    }
    over += `<rect class="scale-handle" x="${scaleAt.x * bl - r}" y="${scaleAt.y * bl - r}" width="${2 * r}" height="${2 * r}" fill="${hot ? '#2563eb' : '#fff'}" stroke="#2563eb" stroke-width="1"><title>Drag to scale the selection</title></rect>`;
  }
  if (this.gesture?.mode === 'select' && this.gesture.points.length > 1) {
    const pts = this.gesture.points;
    const attrs = `fill="#2563eb" fill-opacity="0.06" stroke="#2563eb" stroke-width="${lw}" stroke-dasharray="${lw * 4} ${lw * 3}"`;
    if (this.tool === 'lasso') over += `<polygon points="${pts.map((q) => `${q.x * bl},${q.y * bl}`).join(' ')}" ${attrs}/>`;
    else {
      const [a, b] = [pts[0], pts[pts.length - 1]];
      over += `<rect x="${Math.min(a.x, b.x) * bl}" y="${Math.min(a.y, b.y) * bl}" width="${Math.abs(b.x - a.x) * bl}" height="${Math.abs(b.y - a.y) * bl}" ${attrs}/>`;
    }
  }
  if (this.gesture?.mode === 'bracket') {
    const { start: a, end: b } = this.gesture;
    if (Math.abs(b.x - a.x) > 0.05 && Math.abs(b.y - a.y) > 0.05) {
      const preview: Bracket = { id: 0, kind: this.bracketKind, x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) };
      over += `<g opacity="0.55">${bracketSvg(preview, this.style, '#2563eb')}</g>`;
    }
  }
  if (this.gesture?.mode === 'shape') {
    const sh = this.newShape(this.gesture.start, this.gesture.end, this.gesture.square);
    if (sh) over += `<g opacity="0.55">${shapeSvg(sh, this.style, '#2563eb')}</g>`;
  }
  if (this.gesture?.mode === 'curve') {
    const g = this.gesture;
    const to = this.curveAnchor(g.end, g.from);
    if (dist(g.start, g.end) >= 0.3) over += `<g opacity="0.55">${curveSvg(this.mol, { id: 0, kind: this.curveKind, from: g.from, to }, this.style, '#2563eb')}</g>`;
  }
  if (this.gesture?.mode === 'arrow') {
    const ar = this.newArrow(this.gesture.start, this.gesture.end, this.gesture.free);
    if (ar) over += `<g opacity="0.55">${arrowShapeSvg(ar, this.style, '#2563eb')}</g>`;
  }
  if (this.gesture?.mode === 'stroke' && this.gesture.points.length > 1) {
    // The pen trace is faint and fades out after a moment; the chain it makes is drawn clearly.
    const g = this.gesture;
    const now = performance.now();
    const FADE = 900;
    let i = 0;
    while (i < g.points.length - 1 && now - g.times[i + 1] > FADE) i++;
    const STEP = 6;
    for (let j = i; j < g.points.length - 1; j += STEP) {
      const piece = g.points.slice(j, Math.min(g.points.length, j + STEP + 1));
      const age = (now - g.times[Math.min(g.times.length - 1, j + STEP)]) / FADE;
      const op = 0.3 * Math.max(0, 1 - age);
      if (op < 0.01 || piece.length < 2) continue;
      over += `<polyline points="${piece.map((q) => `${q.x * bl},${q.y * bl}`).join(' ')}" fill="none" stroke="#2563eb" stroke-opacity="${op.toFixed(3)}" stroke-width="${lw * 1.4}" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
  }
  if (this.gesture?.mode === 'stroke' && this.preview) {
    const pm = this.preview.mol;
    for (const id of this.preview.bonds) {
      const b = pm.bonds.get(id)!;
      const p = pm.atom(b.a);
      const q = pm.atom(b.b);
      over += `<line x1="${p.x * bl}" y1="${p.y * bl}" x2="${q.x * bl}" y2="${q.y * bl}" stroke="#1d4ed8" stroke-opacity="0.9" stroke-width="${lw * 1.5}" stroke-linecap="round"/>`;
    }
  }
  // Cleavage sites for HRMS fragments: a red cut across the middle of the bond, or across the
  // middle of its colour change on a half-coloured bond (Leon 2026-12-18).
  const splits = this.cutMarks.size ? cutSplits(this) : null;
  for (const id of this.cutMarks) {
    const b = this.mol.bonds.get(id);
    const hp = b ? undefined : this.mol.haptics.get(id);
    if (!b && !hp) continue;
    // An η bond is drawn from the metal to the centre of the bound atoms.
    const p = b ? this.mol.atom(b.a) : this.mol.atom(hp!.metal);
    const q = b ? this.mol.atom(b.b) : this.mol.centroid(hp!.atoms);
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const nx = -(q.y - p.y) / len;
    const ny = (q.x - p.x) / len;
    let t = 0.5;
    const sp = splits?.get(id);
    // The colour change projected on the bond axis (the second line of a double bond lies beside it).
    if (sp) t = Math.min(0.9, Math.max(0.1, ((sp.x - p.x) * (q.x - p.x) + (sp.y - p.y) * (q.y - p.y)) / (len * len)));
    const mx = p.x + t * (q.x - p.x);
    const my = p.y + t * (q.y - p.y);
    const h = 0.28;
    over += `<line x1="${(mx - nx * h) * bl}" y1="${(my - ny * h) * bl}" x2="${(mx + nx * h) * bl}" y2="${(my + ny * h) * bl}" stroke="#dc2626" stroke-width="${lw * 1.6}" stroke-dasharray="${lw * 2.5} ${lw * 1.5}" stroke-linecap="round" pointer-events="none"/>`;
  }
  over += this.ghostSvg();
  this.overlayLayer.innerHTML = over;
}

// ---------------------------------------------------------------- analysis

/** Background mark of an arrow and its conditions (hover, selection) in the overlay. */
export function arrowMark(this: Editor, ar: Arrow, fill: string): string {
  const bl = this.style.bondLength;
  const e = arrowExtent(ar, this.style);
  const pad = 0.08 * bl;
  return `<rect x="${e.x1 - pad}" y="${e.y1 - pad}" width="${e.x2 - e.x1 + 2 * pad}" height="${e.y2 - e.y1 + 2 * pad}" rx="${0.08 * bl}" fill="${fill}"/>`;
}

/** Through points of a bent arrow, and the tangent handle of the active one (or of points with own handles). */
export function arrowPointMarks(this: Editor, ar: Arrow, active?: number): string {
  if (!ar.via?.length) return '';
  const bl = this.style.bondLength;
  const ctl = arrowControls(ar);
  let out = '';
  for (const [i, v] of ar.via.entries()) {
    // The tangent of every point: a line through it with a round handle at each end.
    const c = ctl[i];
    if (c) {
      out += `<path d="M${c.in.x * bl} ${c.in.y * bl}L${c.out.x * bl} ${c.out.y * bl}" stroke="#2563eb" stroke-opacity="0.5" stroke-width="0.6"/>`;
      for (const q of [c.in, c.out]) out += `<circle cx="${q.x * bl}" cy="${q.y * bl}" r="${(i === active ? 0.055 : 0.045) * bl}" fill="#fff" stroke="#2563eb" stroke-width="0.7"/>`;
    }
    const r = (i === active ? 0.08 : 0.06) * bl;
    out += `<rect x="${v.x * bl - r}" y="${v.y * bl - r}" width="${2 * r}" height="${2 * r}" fill="#fff" stroke="#2563eb" stroke-width="0.8"/>`;
  }
  return out;
}

/** Background mark of a text box (hover, selection) in the overlay. */
export function textRect(this: Editor, t: TextBox, fill: string): string {
  const bl = this.style.bondLength;
  const e = this.textExtent(t);
  const pad = 0.08;
  return `<rect x="${(e.x1 - pad) * bl}" y="${(e.y1 - pad) * bl}" width="${(e.x2 - e.x1 + 2 * pad) * bl}" height="${(e.y2 - e.y1 + 2 * pad) * bl}" rx="${0.08 * bl}" fill="${fill}"/>`;
}

/** The pop-up wheel: inner snapping ring with 15° ticks, outer free ring, current angle. */
export function drawWheel(this: Editor): void {
  const g = this.gesture;
  const angle = g?.mode === 'rotate' ? g.angle + g.fine : 0;
  const R = ROTATE_SNAP_PX;
  const O = ROTATE_OUTER_PX;
  const ticks: string[] = [];
  for (let d = 0; d < 360; d += ROTATE_STEP) {
    const t = (d * Math.PI) / 180;
    const major = d % 90 === 0;
    const r0 = R - (major ? 14 : 8);
    ticks.push(`<line x1="${(Math.sin(t) * r0).toFixed(1)}" y1="${(-Math.cos(t) * r0).toFixed(1)}" x2="${(Math.sin(t) * R).toFixed(1)}" y2="${(-Math.cos(t) * R).toFixed(1)}" class="${major ? 'major' : ''}"/>`);
  }
  const t = (angle * Math.PI) / 180;
  // In a 3D phase the wheel shows the turn about the in-plane axis.
  const d3 = g?.mode === 'rotate' && g.d3 ? (g.d3.angle * 180) / Math.PI + g.fine : null;
  let deg = Math.round((d3 ?? angle) * 10) / 10;
  deg = Math.round((((deg % 360) + 540) % 360 - 180) * 10) / 10;
  this.wheelEl.innerHTML = `<svg viewBox="${-O} ${-O} ${2 * O} ${2 * O}" width="${2 * O}" height="${2 * O}" aria-hidden="true">
    <circle r="${O}" class="outer"/><circle r="${R}" class="inner"/>${ticks.join('')}
    <line x1="0" y1="0" x2="${(Math.sin(t) * O).toFixed(1)}" y2="${(-Math.cos(t) * O).toFixed(1)}" class="hand"/>
    <circle r="4" class="pivot"/>
    <text x="0" y="${-O + 16}" text-anchor="middle">${d3 !== null ? '3D ' : ''}${deg > 0 ? '+' : ''}${deg}°</text></svg>`;
}

/** SVG of the ghost: the new bonds (and atoms) only, faint; existing atoms appear as bare vertices. */
export function ghostSvg(this: Editor): string {
  const g = this.ghost;
  if (!g) return '';
  const ids = new Set<number>();
  for (const a of g.mol.atoms.values()) if (a.id >= g.firstNew) ids.add(a.id);
  for (const b of g.mol.bonds.values()) {
    if (b.id < g.firstNew) continue;
    ids.add(b.a);
    ids.add(b.b);
  }
  const sub = g.mol.subset(ids);
  for (const a of sub.atoms.values()) {
    if (this.mol.atoms.has(a.id)) {
      // An existing atom: only the vertex where the new bonds meet it.
      a.el = 'C';
      delete a.abbr;
      a.charge = 0;
      delete a.isotope;
      delete a.partial;
    }
  }
  // Bonds between two existing atoms are drawn already.
  for (const b of [...sub.bonds.values()]) if (b.id < g.firstNew) sub.bonds.delete(b.id);
  const body = renderBody(sub, { style: this.style, colors: 'mono', dativeArrows: this.settings.dativeArrows, aromaticCircles: this.settings.aromaticCircles, hapticStyle: this.settings.hapticStyle, lonePairs: 'off' });
  return `<g class="ghost" opacity="0.32" pointer-events="none">${body}</g>`;
}
