import type { Geometry3D } from './geometry3d';
import { jmolColor } from '../model/elements';

/**
 * Small ball-and-stick view of a 3D geometry on a canvas: drag turns it, the wheel (or a pinch)
 * zooms, double-click shows it whole again. Drawn back to front; no library, nothing loaded.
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

export interface Viewer3D {
  show(g: Geometry3D | null): void;
  /** Draws a changed geometry of the same molecule without turning or zooming (animation). */
  frame(g: Geometry3D): void;
  resize(): void;
}

export function createViewer(canvas: HTMLCanvasElement): Viewer3D {
  let geom: Geometry3D | null = null;
  let rot: M3 = [...IDENTITY];
  let zoom = 1;
  let radius = 5;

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
        },
      });
    });
    items.sort((u, v) => u.z - v.z);
    for (const it of items) it.paint();
  }

  // Turning: a drag about the screen axes; two pointers zoom.
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [u, v] = [...pointers.values()];
      pinch = Math.hypot(u.x - v.x, u.y - v.y);
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    const now = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, now);
    if (pointers.size === 2) {
      const [u, v] = [...pointers.values()];
      const d = Math.hypot(u.x - v.x, u.y - v.y);
      if (pinch) zoom = Math.min(8, Math.max(0.3, zoom * (d / pinch)));
      pinch = d;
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
  canvas.addEventListener('dblclick', () => {
    rot = [...IDENTITY];
    fit();
    draw();
  });

  return {
    show(g) {
      const same = geom && g && geom.atoms.length === g.atoms.length;
      geom = g;
      if (!same) rot = [...IDENTITY];
      fit();
      draw();
    },
    frame(g) {
      geom = g;
      draw();
    },
    resize: draw,
  };
}
