/**
 * Makes a floating panel (context menu, periodic table) movable inside the app window.
 *
 * A grip strip is kept as the panel's first child (also when the panel's content is
 * replaced). Dragging it moves the panel with mouse, pen or touch (Pointer Events);
 * optionally the panel can also be dragged by its non-interactive parts (padding, row
 * labels). The panel is moved with the CSS `translate` property, so its own layout
 * (left/top/right set by the app or the style sheet) is left alone, and it is always
 * kept inside the window. Arrow keys on the focused grip move it too.
 */

export interface DraggableOptions {
  /** Drag only by the grip, not by other parts of the panel (default false). */
  gripOnly?: boolean;
  /** Forget the moved position each time the panel is shown (default false). */
  resetOnShow?: boolean;
  /**
   * A tool window (Properties, Arrange, MS, Style): the window used last lies on top, and a
   * window that opens is placed where it does not cover another open window.
   */
  window?: boolean;
}

/** Lowest z-index of the tool windows (below pop-up menus and the periodic table). */
const WINDOW_Z = 12;
/** Open tool windows, bottom to top. */
const stack: HTMLElement[] = [];
const windows = new Set<HTMLElement>();
/** Moves a tool window by (dx, dy) and keeps it inside the app window. */
const shifters = new Map<HTMLElement, (dx: number, dy: number) => void>();

/** Distance (px) from the edge of the drawing area within which a window counts as lying at a side bar. */
export const BAR_NEAR = 24;

type Rect = { left: number; top: number; right: number; bottom: number };

/**
 * How a tool window should move when the side bar on `side` opens or closes, given its box
 * and the box of the area it is placed in, before and after: a window at that bar (within
 * `near` px of the area's edge on that side) goes along with that edge; any other window
 * stays where it was on the screen.
 */
export function barShift(
  side: 'left' | 'right',
  before: Rect,
  after: Rect,
  roomBefore: Rect,
  roomAfter: Rect,
  near = BAR_NEAR,
): { dx: number; dy: number } {
  const atBar = side === 'left' ? before.left - roomBefore.left <= near : roomBefore.right - before.right <= near;
  const edge = side === 'left' ? roomAfter.left - roomBefore.left : roomAfter.right - roomBefore.right;
  return { dx: before.left + (atBar ? edge : 0) - after.left, dy: before.top - after.top };
}

/**
 * Runs `change` (which opens or closes the side bar on `side`, shifting the drawing area) so
 * that only the open tool windows lying at that bar move with it; the others stay in place.
 */
export function keepWindowsInPlace(side: 'left' | 'right', change: () => void): void {
  const room = (p: HTMLElement) => ((p.offsetParent as HTMLElement | null) ?? document.documentElement).getBoundingClientRect();
  const open = [...windows].filter(shown).map((p) => ({ p, r: p.getBoundingClientRect(), room: room(p) }));
  change();
  for (const { p, r, room: rb } of open) {
    if (!shown(p)) continue;
    const { dx, dy } = barShift(side, r, p.getBoundingClientRect(), rb, room(p));
    if (dx || dy) shifters.get(p)?.(dx, dy);
  }
}

/** Puts a tool window on top of the others. */
export function bringToFront(panel: HTMLElement): void {
  const i = stack.indexOf(panel);
  if (i >= 0) stack.splice(i, 1);
  stack.push(panel);
  stack.forEach((p, k) => (p.style.zIndex = String(WINDOW_Z + k)));
}

/** Shown: not hidden, and a <dialog> open. */
const shown = (p: HTMLElement) => !p.hidden && (!(p instanceof HTMLDialogElement) || p.open) && p.isConnected;

type Box = { left: number; top: number; right: number; bottom: number };
const overlaps = (a: Box, b: Box, gap = 0) => a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;

/**
 * Where a window with box r should move (dx, dy) so that it covers none of `others`, staying
 * inside the room (vw × vh): the nearest free place beside, below or above another window;
 * no move when it is free already or no place is free.
 */
export function freePlace(r: Box, others: Box[], vw: number, vh: number, gap = 8, margin = MARGIN): { dx: number; dy: number } {
  if (!others.some((o) => overlaps(r, o))) return { dx: 0, dy: 0 };
  const w = r.right - r.left;
  const h = r.bottom - r.top;
  const cands: { x: number; y: number }[] = [];
  for (const o of others) {
    cands.push({ x: o.right + gap, y: r.top }, { x: o.left - gap - w, y: r.top }, { x: r.left, y: o.bottom + gap }, { x: r.left, y: o.top - gap - h });
    cands.push({ x: o.right + gap, y: o.top }, { x: o.left - gap - w, y: o.top }, { x: o.left, y: o.bottom + gap });
  }
  let best: { dx: number; dy: number; d: number } | null = null;
  for (const c of cands) {
    const box = { left: c.x, top: c.y, right: c.x + w, bottom: c.y + h };
    if (box.left < margin || box.top < margin || box.right > vw - margin || box.bottom > vh - margin) continue;
    if (others.some((o) => overlaps(box, o))) continue;
    const dx = c.x - r.left;
    const dy = c.y - r.top;
    const d = Math.hypot(dx, dy);
    if (!best || d < best.d) best = { dx, dy, d };
  }
  return best ? { dx: best.dx, dy: best.dy } : { dx: 0, dy: 0 };
}

export interface Draggable {
  /** Moves the panel back to where the app placed it. */
  reset(): void;
  /** Pushes the panel back inside the window if it sticks out. */
  clamp(): void;
}

/** Gap between a panel and the window edge (px). */
const MARGIN = 4;
/** Movement (px) after which a press on the panel body becomes a drag. */
const THRESHOLD = 4;
/** Elements a press on which is never a drag of the panel. */
const INTERACTIVE = 'button, input, select, textarea, label, a, option, [contenteditable], [data-no-drag]';

/** Where a box at (left, top, w, h) has to move to lie inside a window of size vw × vh. */
export function clampShift(
  r: { left: number; top: number; width: number; height: number },
  vw: number,
  vh: number,
  margin = MARGIN,
): { dx: number; dy: number } {
  const axis = (start: number, size: number, room: number): number => {
    const lo = margin;
    const hi = room - margin - size;
    // A panel larger than the window may move between its two ends, but no further.
    const min = Math.min(lo, hi);
    const max = Math.max(lo, hi);
    return Math.min(Math.max(start, min), max) - start;
  };
  return { dx: axis(r.left, r.width, vw), dy: axis(r.top, r.height, vh) };
}

export function makeDraggable(panel: HTMLElement, options: DraggableOptions = {}): Draggable {
  const grip = document.createElement('div');
  grip.className = 'drag-grip';
  grip.tabIndex = 0;
  grip.setAttribute('role', 'button');
  grip.setAttribute('aria-label', 'Move (drag, or arrow keys)');
  grip.title = 'Drag to move';
  panel.classList.add('draggable');

  let offset = { x: 0, y: 0 };
  const apply = () => {
    panel.style.translate = offset.x || offset.y ? `${offset.x}px ${offset.y}px` : '';
  };

  const clamp = () => {
    if (panel.hidden) return;
    const r = panel.getBoundingClientRect();
    if (!r.width && !r.height) return;
    const root = document.documentElement;
    const { dx, dy } = clampShift(r, root.clientWidth, root.clientHeight);
    if (!dx && !dy) return;
    offset = { x: offset.x + dx, y: offset.y + dy };
    apply();
  };

  const reset = () => {
    offset = { x: 0, y: 0 };
    apply();
  };

  const ensureGrip = () => {
    if (panel.firstElementChild !== grip) panel.prepend(grip);
  };
  ensureGrip();

  /** A tool window that opens: on top, and moved off the other open windows. */
  const opened = () => {
    bringToFront(panel);
    requestAnimationFrame(() => {
      if (!shown(panel)) return;
      const r = panel.getBoundingClientRect();
      const others = [...windows].filter((p) => p !== panel && shown(p)).map((p) => p.getBoundingClientRect()).filter((o) => o.width && o.height);
      const root = document.documentElement;
      const { dx, dy } = freePlace(r, others, root.clientWidth, root.clientHeight);
      if (!dx && !dy) return;
      offset = { x: offset.x + dx, y: offset.y + dy };
      apply();
    });
  };
  if (options.window) {
    windows.add(panel);
    shifters.set(panel, (dx, dy) => {
      offset = { x: offset.x + dx, y: offset.y + dy };
      apply();
      clamp();
    });
    if (shown(panel)) bringToFront(panel);
    // The window used last lies on top (also a click into it, not only a drag).
    panel.addEventListener('pointerdown', () => bringToFront(panel), true);
  }

  // Keep the grip in front when the content is replaced; react to the panel being shown.
  let wasHidden = !shown(panel);
  new MutationObserver(() => {
    ensureGrip();
    const hidden = !shown(panel);
    if (hidden !== wasHidden) {
      wasHidden = hidden;
      if (!hidden && options.resetOnShow) reset();
      if (!hidden && options.window) opened();
    }
    clamp();
  }).observe(panel, { childList: true, attributes: true, attributeFilter: ['hidden', 'style', 'open'] });
  new ResizeObserver(() => clamp()).observe(panel);
  window.addEventListener('resize', clamp);

  // ------------------------------------------------------------ dragging

  let drag: { id: number; x: number; y: number; ox: number; oy: number; active: boolean } | null = null;

  const begin = (e: PointerEvent) => {
    grip.setPointerCapture(e.pointerId);
    drag!.active = true;
    panel.classList.add('dragging');
  };

  panel.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag) return;
    const target = e.target as Element;
    const onGrip = grip.contains(target);
    if (!onGrip && (options.gripOnly || target.closest(INTERACTIVE))) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y, active: false };
    if (onGrip) {
      e.preventDefault();
      begin(e);
    }
  });

  // Moves are listened to on the window: before the threshold the pointer is not captured.
  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.active) {
      if (Math.hypot(dx, dy) < THRESHOLD) return;
      begin(e);
    }
    e.preventDefault();
    offset = { x: drag.ox + dx, y: drag.oy + dy };
    apply();
    clamp();
  });

  const end = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const wasActive = drag.active;
    drag = null;
    panel.classList.remove('dragging');
    if (!wasActive) return;
    // A drag that started on a row label must not count as a click on it.
    const swallow = (ev: Event) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, true), 0);
  };
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);

  grip.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 40 : 10;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    e.stopPropagation(); // not the editor's arrow-key nudge of the selection
    offset = { x: offset.x + d[0], y: offset.y + d[1] };
    apply();
    clamp();
  });

  return { reset, clamp };
}
