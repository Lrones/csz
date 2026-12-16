/** Drawing atoms: labels, group labels, lone pairs and radicals, partial charges, CIP labels, valence warnings. */
import { chargeKind, lonePairCount } from '../model/chemistry';
import { markupSegs } from '../model/label-parser';
import type { Atom, Molecule, Point } from '../model/molecule';
import type { DrawingStyle } from './style';
import { colorsWholeLabel, labelHydrogens, hasLabel, cardinal, freeHAngle, isotopeWidth, hydrogenPosition, isotopeBox, chargeSpot, capHalf } from './labels';
import { symOf, esc, textWidth, cur, setCur, subOf, fmt, type Ctx } from './state';
import { type Run, colorRuns, type GroupLabel, placedGroupUnits, groupLabel, layoutSegs } from './group-labels';
import { color, doubleBondSide } from './bonds';

/** Charge label: formal charges circled (⊕ ⊖), ionic charges plain (+ −). */
export function chargeText(mol: Molecule, atom: Atom): string {
  const charge = atom.charge;
  if (!charge) return '';
  const n = Math.abs(charge);
  const sign = chargeKind(mol, atom) === 'formal' ? (charge > 0 ? '⊕' : '⊖') : charge > 0 ? '+' : '−';
  return (n > 1 ? String(n) : '') + sign;
}

/** tspans for label runs: subscripts lowered, superscripts raised, isomer prefixes italic. */
export function segTspans(runs: Run[], fs: number, anchorFill?: string): string {
  let dy = 0;
  return runs
    .map((r) => {
      const shift = (r.kind === 'sub' ? fs * 0.22 : r.kind === 'sup' ? -fs * 0.38 : 0) - dy;
      dy += shift;
      const attrs = [
        shift ? `dy="${fmt(shift)}"` : '',
        r.kind === 'sub' || r.kind === 'sup' ? `font-size="${fmt(subOf(fs))}"` : '',
        r.kind === 'italic' ? 'font-style="italic"' : '',
        r.bold ? 'font-weight="bold"' : '',
        anchorFill && (r.anchor || r.head) ? `fill="${anchorFill}"` : r.fill ? `fill="${r.fill}"` : '',
      ].filter(Boolean);
      return `<tspan${attrs.length ? ' ' + attrs.join(' ') : ''}>${esc(r.text)}</tspan>`;
    })
    .join('');
}

export function drawGroupLabel(ctx: Ctx, atom: Atom, g: GroupLabel): void {
  const s = ctx.o.style;
  const fs = s.fontSize;
  const p = ctx.pos(atom);
  const col = color(ctx, atom);
  // Only the attachment atom carries the element colour (like the H of NH2); the rest is black.
  // A label with a colour of its own is coloured as a whole.
  const colorize = (r: Run[]) =>
    atom.color ? r.map((x) => ({ ...x, fill: col })) : colorsWholeLabel(atom) && ctx.o.colors === 'jmol' ? colorRuns(r, ctx.o.colors, !!atom.colorH) : r;
  const placed = placedGroupUnits(ctx.mol, atom, s);
  if (placed) {
    // Turned label: each unit upright, set round the head.
    const head = placed[0];
    ctx.ext?.set(atom.id, {
      x1: p.x + Math.min(...placed.map((u) => u.x1)),
      x2: p.x + Math.max(...placed.map((u) => u.x2)),
      y1: p.y + Math.min(...placed.map((u) => u.y1)) - fs * 0.1,
      y2: p.y + Math.max(...placed.map((u) => u.y2)) + fs * 0.1,
      head: { x1: p.x + head.x1, x2: p.x + head.x2, y1: p.y - fs * 0.5, y2: p.y + fs * 0.5 },
    });
    for (const u of placed) {
      const cy = u.cy;
      ctx.out.push(
        `<text x="${fmt(p.x + u.tx)}" y="${fmt(p.y + cy + capHalf(fs))}" font-size="${fmt(fs)}" font-family="${s.fontFamily}" fill="#000"${u.head ? ` data-abbr="${esc(atom.abbr!)}"` : ''}>${segTspans(colorize(u.runs), fs, u.head && !/^#0+$/.test(col) ? col : undefined)}</text>`,
      );
    }
    return;
  }
  const runs = colorize(g.runs);
  const spans = [segTspans(runs, fs, /^#0+$/.test(col) ? undefined : col)];
  const y1 = p.y - fs * 0.5;
  const y2 = p.y + fs * 0.5;
  ctx.ext?.set(atom.id, { x1: p.x + g.startX, x2: p.x + g.startX + g.width, y1, y2, head: { x1: p.x - g.anchorW / 2, x2: p.x + g.anchorW / 2, y1, y2 } });
  ctx.out.push(
    `<text x="${fmt(p.x + g.startX)}" y="${fmt(p.y + capHalf(fs))}" font-size="${fmt(fs)}" font-family="${s.fontFamily}" fill="#000"${atom.abbr ? ` data-abbr="${esc(atom.abbr)}"` : ''}>${spans.join('')}</text>`,
  );
}

/**
 * Editor-only mark for an atom that breaks the valence rules: a dashed red circle around the
 * label, or around the bare vertex of an unlabelled carbon (smaller, so it does not hide the bonds).
 */
export function drawValenceWarning(ctx: Ctx, atom: Atom): void {
  const s = ctx.o.style;
  const p = ctx.pos(atom);
  const e = ctx.ext?.get(atom.id);
  const r = e ? Math.max(s.fontSize * 0.75, (e.x2 - e.x1) / 2 + s.fontSize * 0.15) : s.fontSize * 0.55;
  const cx = e ? (e.x1 + e.x2) / 2 : p.x;
  ctx.out.push(
    `<circle class="valence-warning" cx="${fmt(cx)}" cy="${fmt(p.y)}" r="${fmt(r)}" fill="none" stroke="#d00" stroke-width="${fmt(s.lineWidth)}" stroke-dasharray="1 1"/>`,
  );
}

/**
 * Where the H of a label goes: away from the bonds horizontally (right by default, left when
 * the bonds point right); when bonds leave on both sides, above or below, whichever is freer.
 */
export function hSide(mol: Molecule, atom: Atom): 'left' | 'right' | 'up' | 'down' {
  if (atom.hAngle !== undefined) {
    // A free angle counts as above or below for the rest of the layout (H takes no width beside the symbol).
    return cardinal(atom.hAngle) ?? (Math.sin((atom.hAngle * Math.PI) / 180) >= 0 ? 'down' : 'up');
  }
  const neighbors = mol.neighbors(atom.id);
  if (neighbors.length === 0 && mol.hapticsOf(atom.id).length === 0) {
    return ['O', 'S', 'Se', 'Te', 'F', 'Cl', 'Br', 'I'].includes(atom.el) ? 'left' : 'right';
  }
  const angles = neighbors.map((n) => Math.atan2(n.y - atom.y, n.x - atom.x));
  for (const h of mol.hapticsOf(atom.id)) {
    const c = mol.centroid(h.atoms);
    angles.push(Math.atan2(c.y - atom.y, c.x - atom.x));
  }
  const clearance = (dir: number) => Math.min(...angles.map((a) => Math.abs(Math.atan2(Math.sin(a - dir), Math.cos(a - dir)))));
  const blocked = (dir: number) => clearance(dir) < (50 * Math.PI) / 180;
  const right = blocked(0);
  const left = blocked(Math.PI);
  // The mass number is written upper left of the symbol: an H on the left would collide with it.
  if (atom.isotope && labelHydrogens(mol, atom) > 0 && (right || (neighbors.reduce((acc, n) => acc + (n.x - atom.x), 0) > 0.01))) {
    return clearance(Math.PI / 2) >= clearance(-Math.PI / 2) ? 'down' : 'up';
  }
  if (right && !left) return 'left';
  if (left && !right) return 'right';
  if (right && left && neighbors.length >= 2) return clearance(-Math.PI / 2) >= clearance(Math.PI / 2) ? 'up' : 'down';
  const mx = neighbors.reduce((acc, n) => acc + (n.x - atom.x), 0);
  return mx > 0.01 ? 'left' : 'right';
}

export function drawLabel(ctx: Ctx, atom: Atom): void {
  const { mol, o } = ctx;
  const s = o.style;
  const fs = s.fontSize;
  const p = ctx.pos(atom);
  const group = groupLabel(mol, atom, s);
  if (group) return drawGroupLabel(ctx, atom, group);
  const col = color(ctx, atom);
  const h = labelHydrogens(mol, atom);
  const side = hSide(mol, atom);
  const hLeft = side === 'left';
  const base = p.y + capHalf(fs);
  const sub = subOf(fs);
  const elW = textWidth(symOf(atom), fs);
  const font = `font-family="${s.fontFamily}"`;
  const parts: string[] = [];
  // Element symbol, centred on the atom.
  if (/[_^]/.test(atom.el)) {
    // Free text with markup (L_{ax}, R^1): sub- and superscripts, centred on the atom.
    const g = layoutSegs(markupSegs(symOf(atom)), fs);
    parts.push(`<text x="${fmt(p.x - g.width / 2)}" y="${fmt(base)}" font-size="${fmt(fs)}" ${font} fill="${col}">${segTspans(g.runs, fs)}</text>`);
  } else parts.push(`<text x="${fmt(p.x)}" y="${fmt(base)}" text-anchor="middle" font-size="${fmt(fs)}" ${font} fill="${col}">${esc(symOf(atom))}</text>`);
  let right = p.x + elW / 2;
  let left = p.x - elW / 2;
  if (h > 0) {
    // By default only the element symbol carries the element colour; the attached H stays
    // black unless the atom asks for it (colorH).
    const hCol = atom.colorH || atom.color ? col : '#000';
    const hText = `<tspan>H</tspan>${h > 1 ? `<tspan font-size="${fmt(sub)}" dy="${fmt(fs * 0.22)}">${h}</tspan>` : ''}`;
    const hW = textWidth('H', fs) + (h > 1 ? textWidth(String(h), sub) : 0);
    const free = freeHAngle(atom);
    if (free !== null) {
      // Put by hand at any angle round the symbol.
      const q = hydrogenPosition(mol, atom, s)!;
      const k = s.bondLength;
      parts.push(`<text x="${fmt(q.x * k - hW / 2)}" y="${fmt(q.y * k + capHalf(fs))}" font-size="${fmt(fs)}" ${font} fill="${hCol}">${hText}</text>`);
    } else if (side === 'up' || side === 'down') {
      // Bonds on both sides: H above or below the symbol, centred.
      const y = base + (side === 'up' ? -1 : 1) * fs * 0.95;
      parts.push(`<text x="${fmt(p.x - textWidth('H', fs) / 2)}" y="${fmt(y)}" font-size="${fmt(fs)}" ${font} fill="${hCol}">${hText}</text>`);
    } else if (hLeft) {
      // A mass number stays at its symbol, so the H goes in front of it: H¹⁵N.
      const isoW = atom.isotope ? isotopeWidth(atom, fs) : 0;
      parts.push(`<text x="${fmt(left - isoW - hW)}" y="${fmt(base)}" font-size="${fmt(fs)}" ${font} fill="${hCol}">${hText}</text>`);
      left -= hW + isoW;
    } else {
      parts.push(`<text x="${fmt(right)}" y="${fmt(base)}" font-size="${fmt(fs)}" ${font} fill="${hCol}">${hText}</text>`);
      right += hW;
    }
  }
  if (atom.charge && !ctx.chargeOutside?.has(atom.id)) {
    // Upper right of the symbol (after H when H is on the right), or the first free corner.
    const c = chargeSpot(mol, atom, s);
    parts.push(`<text x="${fmt(p.x + c.x)}" y="${fmt(p.y + c.baseline)}" text-anchor="${c.anchor}" font-size="${fmt(sub)}" ${font} fill="${col}">${esc(chargeText(mol, atom))}</text>`);
  }
  if (atom.isotope) {
    const b = isotopeBox(atom, s);
    parts.push(`<text x="${fmt(p.x + b.x2)}" y="${fmt(p.y + b.y2)}" text-anchor="end" font-size="${fmt(sub)}" ${font} fill="${col}">${esc(String(atom.isotope))}</text>`);
  }
  // Extent of the symbol and the H beside it (charges and isotopes stay outside a highlight).
  const freeH = freeHAngle(atom) !== null;
  const vUp = side === 'up' && h > 0 && !freeH ? fs * 0.95 : 0;
  const vDown = side === 'down' && h > 0 && !freeH ? fs * 0.95 : 0;
  const headW = /[_^]/.test(atom.el) ? layoutSegs(markupSegs(symOf(atom)), fs).width : elW;
  ctx.ext?.set(atom.id, {
    x1: left,
    x2: right,
    y1: p.y - fs * 0.5 - vUp,
    y2: p.y + fs * 0.5 + vDown,
    head: { x1: p.x - headW / 2, x2: p.x + headW / 2, y1: p.y - fs * 0.5, y2: p.y + fs * 0.5 },
  });
  ctx.out.push(...parts);
}

/**
 * Lone pairs and unpaired electrons around an atom, placed in the free directions: away from
 * bonds, from the H of the label and from the charge at the upper right.
 */
/**
 * Symmetric directions for n electron items around an atom: the items go into
 * the free gaps between the taken directions, each gap split evenly, so that
 * e.g. the two lone pairs of a carbonyl O sit at 120° to the bond.
 */
export function electronAngles(taken: number[], n: number): number[] {
  if (n === 0) return [];
  const TAU = Math.PI * 2;
  if (!taken.length) return Array.from({ length: n }, (_, i) => -Math.PI / 2 + (i * TAU) / n);
  const norm = (a: number) => ((a % TAU) + TAU) % TAU;
  const t = taken.map(norm).sort((a, b) => a - b);
  const gaps = t.map((a, i) => ({ start: a, size: i + 1 < t.length ? t[i + 1] - a : t[0] + TAU - a, count: 0 }));
  for (let k = 0; k < n; k++) {
    let best = gaps[0];
    for (const g of gaps) {
      const d = g.size / (g.count + 1) - best.size / (best.count + 1);
      // Near ties go to the larger gap, so pairs stay together on the open side.
      const tie = 0.25;
      if (g.size > best.size + 1e-6 ? d > -tie : d > tie) best = g;
    }
    best.count++;
  }
  const out: number[] = [];
  for (const g of gaps) for (let k = 1; k <= g.count; k++) out.push(g.start + (g.size * k) / (g.count + 1));
  return out;
}

/** Whether a curved arrow starts at this atom (its electrons move: the pairs are shown). */
export function isCurveSource(mol: Molecule, id: number): boolean {
  for (const c of mol.curves.values()) if ('atom' in c.from && c.from.atom === id) return true;
  return false;
}

/** An unpaired electron or a lone pair drawn at an atom: its centre (pt) and direction from the atom. */
export interface ElectronSpot {
  kind: 'pair' | 'single';
  x: number;
  y: number;
  ux: number;
  uy: number;
}

export function electronSpots(mol: Molecule, atom: Atom, s: DrawingStyle, mode: 'off' | 'dots' | 'bar', k: number): ElectronSpot[] {
  // Pairs are shown with the view setting, by the atom's own choice, or where a curved arrow
  // starts: electrons that move are drawn, and the arrow leaves from them.
  const showPairs = atom.lonePairs ?? (mode !== 'off' || isCurveSource(mol, atom.id));
  const pairs = showPairs ? lonePairCount(mol, atom) : 0;
  const singles = atom.radical ?? 0;
  if (!pairs && !singles) return [];
  const p = { x: atom.x * k, y: atom.y * k };
  const fs = s.fontSize;
  const labelled = hasLabel(mol, atom);
  // Directions already taken (screen angles, y down).
  const taken: number[] = [];
  for (const n of mol.neighbors(atom.id)) taken.push(Math.atan2(n.y - atom.y, n.x - atom.x));
  for (const h of mol.hapticsOf(atom.id)) {
    const c = mol.centroid(h.atoms);
    taken.push(Math.atan2(c.y - atom.y, c.x - atom.x));
  }
  if (labelled && labelHydrogens(mol, atom) > 0) {
    taken.push(freeHAngle(atom) ?? { right: 0, left: Math.PI, up: -Math.PI / 2, down: Math.PI / 2 }[hSide(mol, atom)]);
  }
  // The charge sits upper right or at a free corner; with no bonds the even layout already leaves that free.
  if (atom.charge && taken.length) taken.push(labelled ? chargeSpot(mol, atom, s).angle : -Math.PI / 4);
  // The isotope sits upper left, the partial charge where it was put (or the freest side).
  if (atom.isotope && labelled) taken.push((-3 * Math.PI) / 4);
  if (atom.partial) taken.push((partialPosition(mol, atom, s).angle * Math.PI) / 180);
  const items: ('pair' | 'single')[] = [...Array(singles).fill('single'), ...Array(pairs).fill('pair')];
  const angles = electronAngles(taken, items.length);
  return items.map((kind, idx) => {
    const ux = Math.cos(angles[idx]);
    const uy = Math.sin(angles[idx]);
    // Outside the symbol box (wider than high), or close to a bare vertex.
    const box = labelled ? { hw: textWidth(symOf(atom), fs) / 2, hh: capHalf(fs) } : { hw: s.lineWidth, hh: s.lineWidth };
    const t = Math.min(Math.abs(ux) > 1e-6 ? box.hw / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-6 ? box.hh / Math.abs(uy) : Infinity);
    const r = t + fs * 0.2;
    return { kind, x: p.x + ux * r, y: p.y + uy * r, ux, uy };
  });
}

/**
 * Lone pairs drawn at an atom (model units), for curved arrows that start at one of them. Empty
 * when the atom shows none.
 */
export function lonePairSpots(mol: Molecule, atom: Atom, style: DrawingStyle, mode: 'off' | 'dots' | 'bar' = 'off'): Point[] {
  setCur(style);
  const k = style.bondLength;
  return electronSpots(mol, atom, style, mode, k)
    .filter((e) => e.kind === 'pair')
    .map((e) => ({ x: e.x / k, y: e.y / k }));
}

export function drawElectrons(ctx: Ctx, atom: Atom): void {
  const { mol, o } = ctx;
  const s = o.style;
  const mode = o.lonePairs ?? 'off';
  const fs = s.fontSize;
  for (const e of electronSpots(mol, atom, s, mode, s.bondLength)) {
    const c = { x: e.x, y: e.y };
    const [ux, uy] = [e.ux, e.uy];
    const dot = s.lineWidth * 0.95;
    const gap = fs * 0.14;
    if (e.kind === 'single' || mode !== 'bar') {
      const offsets = e.kind === 'single' ? [0] : [-gap, gap];
      for (const k of offsets) ctx.out.push(`<circle cx="${fmt(c.x - uy * k)}" cy="${fmt(c.y + ux * k)}" r="${fmt(dot)}" fill="#000"/>`);
    } else {
      const half = fs * 0.24;
      ctx.out.push(
        `<line x1="${fmt(c.x - uy * half)}" y1="${fmt(c.y + ux * half)}" x2="${fmt(c.x + uy * half)}" y2="${fmt(c.y - ux * half)}" stroke="#000" stroke-width="${fmt(s.lineWidth)}" stroke-linecap="round"/>`,
      );
    }
  }
}

/** Shortest angle between two directions, in degrees (0..180). */
export const angleDiff = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

/**
 * The freest direction around an atom (degrees, 0 = right, 90 = down) for an annotation such as
 * a partial charge: as far as possible from bonds, η bonds, the label's H, charge and isotope and
 * the R/S label. Among equally free directions the upper right wins.
 */
export function freestAngle(mol: Molecule, atom: Atom, cip = false): number {
  const busy: number[] = [];
  const deg = (dx: number, dy: number) => (Math.atan2(dy, dx) * 180) / Math.PI;
  for (const n of mol.neighbors(atom.id)) busy.push(deg(n.x - atom.x, n.y - atom.y));
  for (const h of mol.hapticsOf(atom.id)) {
    const c = mol.centroid(h.atoms);
    busy.push(deg(c.x - atom.x, c.y - atom.y));
  }
  const labelled = hasLabel(mol, atom) && !groupLabelText(atom);
  if (labelled && labelHydrogens(mol, atom) > 0) busy.push(freeHAngle(atom) !== null ? atom.hAngle! : { right: 0, left: 180, up: -90, down: 90 }[hSide(mol, atom)]);
  if (atom.charge) busy.push(hasLabel(mol, atom) ? (chargeSpot(mol, atom, cur).angle * 180) / Math.PI : -30);
  if (atom.isotope) busy.push(-150);
  if (cip) {
    // The R/S label points away from the bonds.
    let vx = 0;
    let vy = 0;
    for (const n of mol.neighbors(atom.id)) {
      const l = Math.hypot(n.x - atom.x, n.y - atom.y) || 1;
      vx -= (n.x - atom.x) / l;
      vy -= (n.y - atom.y) / l;
    }
    busy.push(Math.hypot(vx, vy) < 0.3 ? -45 : deg(vx, vy));
  }
  if (!busy.length) return -45;
  let best = -45;
  let bestScore = -Infinity;
  for (let a = -180; a < 180; a += 5) {
    const free = Math.min(...busy.map((b) => angleDiff(a, b)));
    const score = free - 0.01 * angleDiff(a, -45);
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = a;
    }
  }
  return best;
}

/** Whether the atom is drawn as a group abbreviation (OMe, CO2Me...). */
export function groupLabelText(atom: Atom): boolean {
  return !!atom.abbr;
}

/** Where the partial charge (δ+, δ−) of an atom sits, in model units: on a circle of fixed radius around the atom. */
export function partialPosition(mol: Molecule, atom: Atom, style: DrawingStyle, cip = false): Point & { angle: number } {
  const angle = atom.partialAngle ?? freestAngle(mol, atom, cip);
  const r = (hasLabel(mol, atom) ? style.fontSize * 1.0 : style.fontSize * 0.9) / style.bondLength;
  const rad = (angle * Math.PI) / 180;
  return { x: atom.x + Math.cos(rad) * r, y: atom.y + Math.sin(rad) * r, angle };
}

export function drawAnnotations(ctx: Ctx): void {
  const { mol, o } = ctx;
  const s = o.style;
  const small = s.fontSize * 0.75;
  const font = `font-family="${s.fontFamily}"`;
  for (const atom of mol.atoms.values()) {
    const p = ctx.pos(atom);
    // Point away from the bonds.
    let vx = 0;
    let vy = 0;
    for (const n of mol.neighbors(atom.id)) {
      const q = ctx.pos(n);
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      vx -= (q.x - p.x) / l;
      vy -= (q.y - p.y) / l;
    }
    const l = Math.hypot(vx, vy);
    const dir = l < 0.3 ? { x: 0.7, y: -0.7 } : { x: vx / l, y: vy / l };
    const r = s.fontSize * 0.95;
    const cip = o.atomCip?.get(atom.id);
    if (cip) {
      ctx.out.push(
        `<text x="${fmt(p.x + dir.x * r)}" y="${fmt(p.y + dir.y * r + small * 0.35)}" text-anchor="middle" font-size="${fmt(small)}" ${font} fill="#555">(<tspan font-style="italic">${esc(cip)}</tspan>)</text>`,
      );
    }
    if (atom.partial) {
      // On a circle of fixed radius around the atom: where the user dragged it, else the freest spot.
      const k = s.bondLength;
      const q = partialPosition(mol, atom, s, !!cip);
      ctx.out.push(
        `<text x="${fmt(q.x * k)}" y="${fmt(q.y * k + small * 0.35)}" text-anchor="middle" font-size="${fmt(small)}" ${font} fill="${color(ctx, atom)}">${esc(atom.partial)}</text>`,
      );
    }
  }
  for (const bond of mol.bonds.values()) {
    const cip = o.bondCip?.get(bond.id);
    if (!cip) continue;
    const pa = ctx.pos(mol.atom(bond.a));
    const pb = ctx.pos(mol.atom(bond.b));
    const side = doubleBondSide(ctx, bond) || 1;
    const len = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
    const nx = (-(pb.y - pa.y) / len) * -side;
    const ny = ((pb.x - pa.x) / len) * -side;
    const m = { x: (pa.x + pb.x) / 2 + nx * s.fontSize * 0.8, y: (pa.y + pb.y) / 2 + ny * s.fontSize * 0.8 };
    ctx.out.push(
      `<text x="${fmt(m.x)}" y="${fmt(m.y + small * 0.35)}" text-anchor="middle" font-size="${fmt(small)}" ${font} fill="#555">(<tspan font-style="italic">${esc(cip)}</tspan>)</text>`,
    );
  }
}
