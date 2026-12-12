import { describe, expect, it } from 'vitest';
import { clampShift, barShift } from '../src/editor/draggable';

describe('clampShift (movable panels stay inside the window)', () => {
  it('leaves a panel alone that lies inside', () => {
    expect(clampShift({ left: 100, top: 100, width: 200, height: 150 }, 800, 600)).toEqual({ dx: 0, dy: 0 });
  });

  it('pushes a panel back from the right and bottom edge', () => {
    expect(clampShift({ left: 700, top: 500, width: 200, height: 150 }, 800, 600)).toEqual({ dx: -104, dy: -54 });
  });

  it('pushes a panel back from the left and top edge', () => {
    expect(clampShift({ left: -50, top: -20, width: 200, height: 150 }, 800, 600)).toEqual({ dx: 54, dy: 24 });
  });

  it('lets a panel taller than the window move between its two ends only', () => {
    // 1000 px tall in a 600 px window: top may lie between -404 and 4.
    expect(clampShift({ left: 10, top: -200, width: 200, height: 1000 }, 800, 600).dy).toBe(0);
    expect(clampShift({ left: 10, top: 50, width: 200, height: 1000 }, 800, 600).dy).toBe(-46);
    expect(clampShift({ left: 10, top: -500, width: 200, height: 1000 }, 800, 600).dy).toBe(96);
  });
});

import { freePlace } from '../src/editor/draggable';
describe('freePlace', () => {
  it('moves an opening window off an open one, to the nearest free place', () => {
    const open = { left: 10, top: 10, right: 310, bottom: 210 };
    const r = { left: 20, top: 20, right: 220, bottom: 120 };
    const { dx, dy } = freePlace(r, [open], 1200, 800);
    const moved = { left: r.left + dx, top: r.top + dy, right: r.right + dx, bottom: r.bottom + dy };
    expect(moved.left >= open.right || moved.top >= open.bottom).toBe(true);
    expect(freePlace({ left: 400, top: 20, right: 500, bottom: 80 }, [open], 1200, 800)).toEqual({ dx: 0, dy: 0 });
  });
});

describe('barShift', () => {
  const room = { left: 100, top: 50, right: 900, bottom: 700 };
  const box = (left: number, top: number) => ({ left, top, right: left + 200, bottom: top + 150 });
  it('lets a window at the left bar move with the edge of the drawing area', () => {
    const wider = { ...room, left: 250 };
    expect(barShift('left', box(110, 60), box(260, 60), room, wider)).toEqual({ dx: 0, dy: 0 });
  });
  it('keeps a window away from the left bar in place on the screen', () => {
    expect(barShift('left', box(400, 60), box(550, 60), room, { ...room, left: 250 })).toEqual({ dx: -150, dy: 0 });
  });
  it('moves a left-anchored window at the right bar along with the right edge', () => {
    // The right bar opens: the area's right edge moves 250 px to the left, the window did not move.
    expect(barShift('right', box(690, 60), box(690, 60), room, { ...room, right: 650 })).toEqual({ dx: -250, dy: 0 });
  });
  it('keeps a right-anchored window away from the right bar in place', () => {
    // The window is pinned to the right edge by CSS and was pulled 250 px to the left.
    expect(barShift('right', box(300, 60), box(50, 60), room, { ...room, right: 650 })).toEqual({ dx: 250, dy: 0 });
  });
});
