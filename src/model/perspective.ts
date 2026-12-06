import type { Haptic, Molecule, Point } from './molecule';

/**
 * Perspective view of η-bound rings (Cp in ferrocene, η6-benzene...): the ring is drawn as a
 * regular polygon perpendicular to the metal–ring axis, seen slightly from above, so it appears
 * flattened along that axis; its front edge (the one nearest the viewer) is a bold bond.
 * Everything is stored in the drawing itself (atom positions, bold bonds), so the .csz file,
 * exports and the chemistry are unaffected: bold bonds carry no stereo meaning.
 */

/** Apparent height : width of a tilted ring (sine of the viewing angle above the ring plane). */
export const PERSPECTIVE_TILT = 0.38;

/** The closed ring (in cyclic order) of an η bond, or null for an open π system (η3-allyl, η2-ethylene). */
export function hapticRing(mol: Molecule, h: Haptic): number[] | null {
  if (h.atoms.length < 3) return null;
  const ring = mol.rings().find((r) => r.length === h.atoms.length && r.every((x) => h.atoms.includes(x)));
  return ring ?? null;
}

/** A ring is shown in perspective when one of its bonds is drawn bold (the front edge). */
export function isPerspective(mol: Molecule, h: Haptic): boolean {
  const ring = hapticRing(mol, h);
  return !!ring && ring.some((id, i) => mol.bondBetween(id, ring[(i + 1) % ring.length])?.stereo === 'bold');
}

/**
 * Redraws the ring of η bond `h` in perspective (on = true) or flat, facing the metal with an
 * edge (on = false). The ring keeps its centre; substituents on the ring follow it radially.
 * Returns false when the η bond has no closed ring.
 */
export function setPerspective(mol: Molecule, h: Haptic, on: boolean): boolean {
  const ring = hapticRing(mol, h);
  if (!ring) return false;
  const n = ring.length;
  const metal = mol.atom(h.metal);
  const c = mol.centroid(ring);
  // Axis from the metal to the ring centre (screen), and the in-plane direction across it.
  let ux = c.x - metal.x;
  let uy = c.y - metal.y;
  const ul = Math.hypot(ux, uy);
  if (ul < 1e-6) [ux, uy] = [0, -1];
  else [ux, uy] = [ux / ul, uy / ul];
  let v = { x: -uy, y: ux };
  // Seen from above: the near side of the ring lies lower on the screen (or to the right for a
  // horizontal axis). Flat: the edge faces the metal.
  const side = Math.abs(uy) > 0.2 ? Math.sign(uy) : Math.sign(ux) || 1;
  const f = on ? { x: side * ux, y: side * uy } : { x: -ux, y: -uy };
  const k = on ? PERSPECTIVE_TILT : 1;
  if (v.x < 0 || (Math.abs(v.x) < 1e-9 && v.y < 0)) v = { x: -v.x, y: -v.y };
  const R = 1 / (2 * Math.sin(Math.PI / n));
  // Ring beyond the metal (seen from the metal's side, e.g. the upper Cp of ferrocene): an
  // edge in front. Ring in front of the metal (the lower Cp): a vertex in front, so that the
  // η line meets an edge at the back instead of running onto an atom (staggered sandwich).
  // Odd rings flat: an edge faces the metal.
  const vertexFront = on && n % 2 === 1 && f.x * ux + f.y * uy > 0;
  const start = vertexFront ? Math.PI / 2 : Math.PI / 2 - Math.PI / n;
  const angles = Array.from({ length: n }, (_, i) => start + (2 * Math.PI * i) / n);
  const radial = (t: number): Point => ({ x: Math.cos(t) * v.x + k * Math.sin(t) * f.x, y: Math.cos(t) * v.y + k * Math.sin(t) * f.y });
  const target = angles.map((t) => {
    const r = radial(t);
    return { x: c.x + R * r.x, y: c.y + R * r.y };
  });
  // Keep the drawn cyclic order and start at the atom nearest the first vertex, in the turning
  // direction that moves the atoms least.
  const assign = (dir: 1 | -1) => {
    let best: { cost: number; map: number[] } | null = null;
    for (let s = 0; s < n; s++) {
      const map = target.map((_, i) => ring[(s + dir * i + n * n) % n]);
      const cost = map.reduce((sum, id, i) => sum + (mol.atom(id).x - target[i].x) ** 2 + (mol.atom(id).y - target[i].y) ** 2, 0);
      if (!best || cost < best.cost) best = { cost, map };
    }
    return best!;
  };
  const fwd = assign(1);
  const back = assign(-1);
  const order = (fwd.cost <= back.cost ? fwd : back).map;

  const inRing = new Set(ring);
  order.forEach((id, i) => {
    const a = mol.atom(id);
    a.x = target[i].x;
    a.y = target[i].y;
    // Substituents point radially outwards (foreshortened in perspective); whatever hangs on
    // them moves along rigidly.
    for (const nb of mol.neighbors(id)) {
      if (inRing.has(nb.id) || nb.id === h.metal) continue;
      const r = radial(angles[i]);
      const to = { x: a.x + r.x, y: a.y + r.y };
      const dx = to.x - nb.x;
      const dy = to.y - nb.y;
      for (const sid of subtree(mol, nb.id, new Set([...inRing, h.metal]))) {
        mol.atom(sid).x += dx;
        mol.atom(sid).y += dy;
      }
    }
  });
  // Front edge bold, every other ring bond plain.
  ring.forEach((id, i) => {
    const b = mol.bondBetween(id, ring[(i + 1) % n]);
    if (b && (b.stereo === 'bold' || b.stereo === 'none')) b.stereo = 'none';
  });
  if (on) {
    // The edge(s) at the front: one edge, or both edges at the front vertex.
    const fronts = vertexFront ? [[order[n - 1], order[0]], [order[0], order[1]]] : [[order[0], order[1]]];
    for (const [a, b] of fronts) {
      const bond = mol.bondBetween(a, b);
      if (bond && bond.order === 1) bond.stereo = 'bold';
    }
  }
  return true;
}

/** Atoms reachable from `start` without entering `stop`. */
function subtree(mol: Molecule, start: number, stop: Set<number>): number[] {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const nb of mol.neighbors(cur)) {
      if (stop.has(nb.id) || seen.has(nb.id)) continue;
      seen.add(nb.id);
      queue.push(nb.id);
    }
  }
  return [...seen];
}
