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

  // Keep the grip in front when the content is replaced; react to the panel being shown.
  let wasHidden = panel.hidden;
  new MutationObserver(() => {
    ensureGrip();
    if (panel.hidden !== wasHidden) {
      wasHidden = panel.hidden;
      if (!panel.hidden && options.resetOnShow) reset();
    }
    clamp();
  }).observe(panel, { childList: true, attributes: true, attributeFilter: ['hidden', 'style'] });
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
