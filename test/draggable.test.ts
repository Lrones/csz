import { describe, expect, it } from 'vitest';
import { clampShift } from '../src/editor/draggable';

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
