import type { Geometry3D } from './geometry3d';
import { jmolColor } from '../model/elements';

/**
 * Small ball-and-stick view of a 3D geometry on a canvas: drag turns it, the wheel (or a pinch)
 * zooms, double-click shows it whole again. Drawn back to front; no library, nothing loaded.
 *
 * In move mode a drag that starts on an atom moves it in the screen plane (its hydrogens and
 * other end atoms come along); turning the view sets the direction it moves in, so depth is
 * reached by turning first. A drag on empty space still turns.
 */

type M3 = [number, number, number, number, number, number, number, number, number];

const IDENTITY: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function mul(a: M3, b: M3): M3 {
  const r = new Array(9).fill(0) as M3;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[3 * i + j] += a[3 * i + k] * b[3 * k + j];
  return r;
}

function axisRotation(x: number, y: number, z: number, t: number): M3 {
  const c = Math.cos(t);
  const s = Math.sin(t);
  const C = 1 - c;
  return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
}

/** Ball radii (Å) for the view: smaller hydrogens, larger metals. */
function ballRadius(el: string): number {
  if (el === 'H') return 0.2;
  if (['C', 'N', 'O', 'F'].includes(el)) return 0.32;
  if (['P', 'S', 'Cl', 'Si', 'B', 'Br', 'Se'].includes(el)) return 0.4;
  if (el === 'I') return 0.45;
  return 0.48;
}

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f));
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

export interface MoveEvent {
  /** The atom picked up. */
  atom: number;
  /** All atoms moved with it (the atom first). */
  moved: number[];
  /** Their coordinates before the drag, in the order of `moved`. */
  before: [number, number, number][];
}

export interface ViewerOptions {
  /** Called once a drag has moved atoms (on release). */
  onMoved?: (e: MoveEvent) => void;
}

export interface Viewer3D {
  show(g: Geometry3D | null): void;
  /** Redraws changed coordinates of the same structure, keeping the view (turn and zoom). */
  update(g: Geometry3D): void;
  resize(): void;
  /** Move mode: a drag on an atom moves it. */
  setMoveMode(on: boolean): void;
  /** Atoms marked as held (drawn with a ring). */
  setHeld(atoms: Iterable<number>): void;
}

/**
 * Atoms that move with a picked atom: its neighbours that have no other neighbour (hydrogens,
 * halogens, carbonyl O…), unless the picked atom is such an end atom itself.
 */
export function carriedAtoms(g: Geometry3D, atom: number): number[] {
  const nb: number[][] = g.atoms.map(() => []);
  for (const b of g.bonds) {
    if (b.order === 0) continue;
    nb[b.a].push(b.b);
    nb[b.b].push(b.a);
  }
  if (nb[atom].length <= 1) return [atom];
  return [atom, ...nb[atom].filter((j) => nb[j].length === 1)];
}

/**
 * Model-space displacement for a screen drag (dx right, dy down, in pixels) under the view
 * rotation `rot` (row-major, model → view) and `pxPerAngstrom`: the inverse rotation of the
 * in-plane vector, so the atom follows the pointer whatever the view.
 */
export function screenToModel(rot: readonly number[], dx: number, dy: number, pxPerAngstrom: number): [number, number, number] {
  const vx = dx / pxPerAngstrom;
  const vy = -dy / pxPerAngstrom;
  // Transpose of an orthonormal rotation is its inverse.
  return [rot[0] * vx + rot[3] * vy, rot[1] * vx + rot[4] * vy, rot[2] * vx + rot[5] * vy];
}

export function createViewer(canvas: HTMLCanvasElement, options: ViewerOptions = {}): Viewer3D {
  let geom: Geometry3D | null = null;
  let rot: M3 = [...IDENTITY];
  let zoom = 1;
  let radius = 5;
  let moveMode = false;
  let held = new Set<number>();
  let hover = -1;
  /** Projected atoms of the last drawing, for picking. */
  let projected: { sx: number; sy: number; z: number; r: number; f: number }[] = [];
  let pxScale = 1;

  function fit(): void {
    if (!geom) return;
    radius = Math.max(2, ...geom.atoms.map((a) => Math.hypot(a.x, a.y, a.z) + ballRadius(a.el)));
    zoom = 1;
  }

  function draw(): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!geom) return;
    const scale = (Math.min(w, h) / 2 / radius) * zoom * 0.95;
    pxScale = scale;
    const p = geom.atoms.map((a) => {
      const x = rot[0] * a.x + rot[1] * a.y + rot[2] * a.z;
      const y = rot[3] * a.x + rot[4] * a.y + rot[5] * a.z;
      const z = rot[6] * a.x + rot[7] * a.y + rot[8] * a.z;
      // Gentle perspective.
      const f = 1 / (1 - z / (radius * 6));
      return { sx: w / 2 + x * scale * f, sy: h / 2 - y * scale * f, z, f };
    });
    type Item = { z: number; paint: () => void };
    const items: Item[] = [];
    for (const b of geom.bonds) {
      const A = p[b.a];
      const B = p[b.b];
      const ea = geom.atoms[b.a].el;
      const eb = geom.atoms[b.b].el;
      const width = (b.order === 0 ? 0.05 : 0.13) * scale * ((A.f + B.f) / 2);
      const mx = (A.sx + B.sx) / 2;
      const my = (A.sy + B.sy) / 2;
      const half = (from: typeof A, el: string, z: number) =>
        items.push({
          z,
          paint: () => {
            ctx.strokeStyle = shade(jmolColor(el), -0.15);
            ctx.lineWidth = width;
            ctx.lineCap = 'round';
            ctx.setLineDash(b.order === 0 ? [width * 2, width * 2] : []);
            ctx.beginPath();
            ctx.moveTo(from.sx, from.sy);
            ctx.lineTo(mx, my);
            ctx.stroke();
          },
        });
      // Each half lies just behind its atom.
      half(A, ea, (A.z * 3 + B.z) / 4 - 0.01);
      half(B, eb, (B.z * 3 + A.z) / 4 - 0.01);
    }
    geom.atoms.forEach((a, i) => {
      const q = p[i];
      const r = ballRadius(a.el) * scale * q.f;
      items.push({
        z: q.z,
        paint: () => {
          const base = jmolColor(a.el);
          const g = ctx.createRadialGradient(q.sx - r * 0.35, q.sy - r * 0.35, r * 0.1, q.sx, q.sy, r);
          g.addColorStop(0, shade(base, 0.7));
          g.addColorStop(0.6, base);
          g.addColorStop(1, shade(base, -0.45));
          ctx.setLineDash([]);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(q.sx, q.sy, r, 0, 2 * Math.PI);
          ctx.fill();
          ctx.strokeStyle = 'rgb(0 0 0 / 25%)';
          ctx.lineWidth = 0.6;
          ctx.stroke();
          if (held.has(i) || (moveMode && hover === i)) {
            ctx.strokeStyle = held.has(i) ? '#d9480f' : '#1c7ed6';
            ctx.lineWidth = 2;
            ctx.setLineDash(held.has(i) && hover !== i ? [] : [3, 2]);
            ctx.beginPath();
            ctx.arc(q.sx, q.sy, r + 2.5, 0, 2 * Math.PI);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        },
      });
    });
    items.sort((u, v) => u.z - v.z);
    for (const it of items) it.paint();
    projected = p.map((q, i) => ({ ...q, r: ballRadius(geom!.atoms[i].el) * scale * q.f }));
  }

  /** The front-most atom under a point (canvas pixels), or −1; a little slack for fingers. */
  function pick(x: number, y: number, slack = 0): number {
    let best = -1;
    let bestZ = -Infinity;
    projected.forEach((q, i) => {
      if (Math.hypot(x - q.sx, y - q.sy) <= Math.max(q.r, 6) + slack && q.z > bestZ) {
        best = i;
        bestZ = q.z;
      }
    });
    return best;
  }

  const local = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  // Turning: a drag about the screen axes; two pointers zoom. In move mode a drag that starts
  // on an atom moves it (and its end atoms) in the screen plane.
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  let drag: (MoveEvent & { pointer: number; moved: number[] }) | null = null;
  let dragged = false;
  canvas.style.touchAction = 'none';
  // Focusable, so that Ctrl+Z reaches the window that holds the view.
  if (canvas.tabIndex < 0) canvas.tabIndex = 0;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      // A second finger: zoom instead of moving.
      cancelDrag();
      const [u, v] = [...pointers.values()];
      pinch = Math.hypot(u.x - v.x, u.y - v.y);
      return;
    }
    if (moveMode && geom && pointers.size === 1) {
      const pt = local(e);
      const atom = pick(pt.x, pt.y, e.pointerType === 'touch' ? 8 : 2);
      if (atom >= 0) {
        const moved = carriedAtoms(geom, atom);
        drag = { atom, moved, before: moved.map((i) => [geom!.atoms[i].x, geom!.atoms[i].y, geom!.atoms[i].z]), pointer: e.pointerId };
        dragged = false;
        hover = atom;
        canvas.style.cursor = 'grabbing';
        draw();
      }
    }
  });
  function cancelDrag(): void {
    if (!drag || !geom) return;
    drag.moved.forEach((i, k) => ([geom!.atoms[i].x, geom!.atoms[i].y, geom!.atoms[i].z] = drag!.before[k]));
    drag = null;
    draw();
  }
  canvas.addEventListener('pointermove', (e) => {
    const last = pointers.get(e.pointerId);
    if (!last) {
      if (moveMode && e.pointerType !== 'touch') {
        const pt = local(e);
        const h = pick(pt.x, pt.y, 2);
        canvas.style.cursor = h >= 0 ? 'grab' : '';
        if (h !== hover) {
          hover = h;
          draw();
        }
      }
      return;
    }
    const now = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, now);
    if (pointers.size === 2) {
      const [u, v] = [...pointers.values()];
      const d = Math.hypot(u.x - v.x, u.y - v.y);
      if (pinch) zoom = Math.min(8, Math.max(0.3, zoom * (d / pinch)));
      pinch = d;
    } else if (drag && drag.pointer === e.pointerId && geom) {
      // Pixels per Å at the atom's depth (the gentle perspective).
      const f = projected[drag.atom]?.f ?? 1;
      const [mx, my, mz] = screenToModel(rot, now.x - last.x, now.y - last.y, pxScale * f);
      for (const i of drag.moved) {
        const a = geom.atoms[i];
        a.x += mx;
        a.y += my;
        a.z += mz;
      }
      dragged = true;
    } else {
      const dx = now.x - last.x;
      const dy = now.y - last.y;
      const len = Math.hypot(dx, dy);
      if (len) rot = mul(axisRotation(dy / len, dx / len, 0, len * 0.01), rot);
    }
    draw();
  });
  const end = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    pinch = 0;
    if (drag && drag.pointer === e.pointerId) {
      const done = drag;
      drag = null;
      canvas.style.cursor = moveMode ? 'grab' : '';
      if (e.type === 'pointercancel') {
        drag = done;
        cancelDrag();
      } else if (dragged) options.onMoved?.({ atom: done.atom, moved: done.moved, before: done.before });
      if (e.pointerType === 'touch') hover = -1;
      draw();
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoom = Math.min(8, Math.max(0.3, zoom * Math.exp(-e.deltaY * 0.0015)));
      draw();
    },
    { passive: false },
  );
  canvas.addEventListener('dblclick', (e) => {
    // In move mode a double click on an atom is not a reset.
    if (moveMode) {
      const r = canvas.getBoundingClientRect();
      if (pick(e.clientX - r.left, e.clientY - r.top, 2) >= 0) return;
    }
    rot = [...IDENTITY];
    fit();
    draw();
  });

  return {
    show(g) {
      const same = geom && g && geom.atoms.length === g.atoms.length;
      geom = g;
      drag = null;
      if (!same) rot = [...IDENTITY];
      fit();
      draw();
    },
    update(g) {
      geom = g;
      drag = null;
      draw();
    },
    resize: draw,
    setMoveMode(on) {
      moveMode = on;
      hover = -1;
      canvas.style.cursor = '';
      cancelDrag();
      draw();
    },
    setHeld(atoms) {
      held = new Set(atoms);
      draw();
    },
  };
}
