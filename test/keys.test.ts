import { describe, expect, it } from 'vitest';
import { ElementKeys } from '../src/editor/keys';

const el = (label: string, upgrade: boolean) => ({ type: 'set', label, abbr: false, upgrade });
const grp = (label: string, upgrade: boolean) => ({ type: 'set', label, abbr: true, upgrade });

/** Types a word with 100 ms between keys and returns the last result. */
function type(k: ElementKeys, word: string, start = 0) {
  let res = null;
  [...word].forEach((c, i) => (res = k.press(c, start + i * 100)));
  return res;
}

describe('hover + key element entry', () => {
  it('sets one-letter elements immediately', () => {
    const k = new ElementKeys();
    expect(k.press('n', 0)).toEqual(el('N', false));
    expect(k.press('O', 2000)).toEqual(el('O', false));
  });
  it('upgrades to a two-letter symbol on a quick second key (Cl, Br, Fe)', () => {
    const k = new ElementKeys();
    expect(k.press('c', 0)).toMatchObject({ label: 'C' });
    expect(k.press('l', 300)).toEqual(el('Cl', true));
    expect(k.press('b', 1000)).toMatchObject({ label: 'B' });
    expect(k.press('r', 1200)).toEqual(el('Br', true));
    expect(k.press('f', 3000)).toMatchObject({ label: 'F' });
    expect(k.press('e', 3100)).toEqual(el('Fe', true));
  });
  it('waits for the second letter when there is no one-letter element (Zn, Mg)', () => {
    const k = new ElementKeys();
    expect(k.press('z', 0)).toEqual({ type: 'pending', prefix: 'Z' });
    expect(k.press('n', 100)).toEqual(el('Zn', false));
    expect(k.press('m', 500)).toEqual({ type: 'pending', prefix: 'M' });
    expect(k.press('g', 600)).toEqual(el('Mg', false));
  });
  it('treats a late second key as a new element', () => {
    const k = new ElementKeys(800);
    k.press('c', 0);
    expect(k.press('o', 2000)).toEqual(el('O', false));
  });
  it('starts over when the next letter does not continue a symbol', () => {
    const k = new ElementKeys();
    k.press('n', 0);
    // N, O: the nitrosyl group NO wins over nobelium (Leon 2026-12-15).
    expect(k.press('o', 100)).toEqual(grp('NO', true));
    k.press('b', 1000);
    // No symbol starts with "bq": the second key starts over (and q is no symbol at all).
    expect(k.press('q', 1100)).toBeNull();
    k.press('o', 3000);
    expect(k.press('h', 3100)).toEqual(el('H', false));
  });
});

describe('group abbreviations by key', () => {
  it('recognises the IUPAC abbreviations while typing', () => {
    expect(type(new ElementKeys(), 'me')).toEqual(grp('Me', false));
    expect(type(new ElementKeys(), 'ph')).toEqual(grp('Ph', true));
    expect(type(new ElementKeys(), 'tms')).toEqual(grp('TMS', true)); // T -> Tm -> TMS
    expect(type(new ElementKeys(), 'boc')).toEqual(grp('Boc', true)); // B -> Bo(c)
    expect(type(new ElementKeys(), 'tbu')).toEqual(grp('tBu', true)); // T -> Tb -> tBu
  });
  it('upgrades element by element into a longer group (O -> OMe, C -> Co -> CO2Me)', () => {
    const k = new ElementKeys();
    expect(k.press('o', 0)).toEqual(el('O', false));
    expect(k.press('m', 100)).toEqual({ type: 'pending', prefix: 'Om' });
    expect(k.press('e', 200)).toEqual(grp('OMe', true));
    const k2 = new ElementKeys();
    expect(k2.press('c', 1000)).toEqual(el('C', false));
    expect(k2.press('o', 1100)).toEqual(el('Co', true));
    expect(k2.press('2', 1200)).toEqual({ type: 'pending', prefix: 'Co2' });
    k2.press('m', 1300);
    expect(k2.press('e', 1400)).toEqual(grp('CO2Me', true));
  });
  it('prefers acetyl and propyl over actinium and praseodymium, cyano over Cn', () => {
    expect(type(new ElementKeys(), 'ac')).toEqual(grp('Ac', false));
    expect(type(new ElementKeys(), 'pr')).toEqual(grp('Pr', true));
    expect(type(new ElementKeys(), 'cn')).toEqual(grp('CN', true));
  });
  it('keeps two-letter elements that are no group (Cl, Si)', () => {
    expect(type(new ElementKeys(), 'cl')).toEqual(el('Cl', true));
    expect(type(new ElementKeys(), 'si')).toEqual(el('Si', true));
  });
});
