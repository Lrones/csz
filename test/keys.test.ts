import { describe, expect, it } from 'vitest';
import { ElementKeys } from '../src/editor/keys';

describe('hover + key element entry', () => {
  it('sets one-letter elements immediately', () => {
    const k = new ElementKeys();
    expect(k.press('n', 0)).toEqual({ type: 'set', el: 'N', upgrade: false });
    expect(k.press('O', 2000)).toEqual({ type: 'set', el: 'O', upgrade: false });
  });
  it('upgrades to a two-letter symbol on a quick second key (Cl, Br, Fe)', () => {
    const k = new ElementKeys();
    expect(k.press('c', 0)).toMatchObject({ el: 'C' });
    expect(k.press('l', 300)).toEqual({ type: 'set', el: 'Cl', upgrade: true });
    expect(k.press('b', 1000)).toMatchObject({ el: 'B' });
    expect(k.press('r', 1200)).toEqual({ type: 'set', el: 'Br', upgrade: true });
    expect(k.press('f', 3000)).toMatchObject({ el: 'F' });
    expect(k.press('e', 3100)).toEqual({ type: 'set', el: 'Fe', upgrade: true });
  });
  it('waits for the second letter when there is no one-letter element (Zn, Mg)', () => {
    const k = new ElementKeys();
    expect(k.press('z', 0)).toEqual({ type: 'pending', prefix: 'Z' });
    expect(k.press('n', 100)).toEqual({ type: 'set', el: 'Zn', upgrade: false });
    expect(k.press('m', 500)).toEqual({ type: 'pending', prefix: 'M' });
    expect(k.press('g', 600)).toEqual({ type: 'set', el: 'Mg', upgrade: false });
  });
  it('treats a late second key as a new element', () => {
    const k = new ElementKeys(800);
    k.press('c', 0);
    expect(k.press('o', 2000)).toEqual({ type: 'set', el: 'O', upgrade: false });
  });
  it('starts over when the second letter does not form a symbol', () => {
    const k = new ElementKeys();
    k.press('n', 0);
    expect(k.press('o', 100)).toEqual({ type: 'set', el: 'No', upgrade: true });
    k.press('c', 1000);
    // Cn (Z = 112) is excluded: the second key starts over.
    expect(k.press('n', 1100)).toEqual({ type: 'set', el: 'N', upgrade: false });
    k.press('o', 3000);
    expect(k.press('h', 3100)).toEqual({ type: 'set', el: 'H', upgrade: false });
  });
});
