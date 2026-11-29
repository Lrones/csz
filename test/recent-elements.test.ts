import { describe, expect, it } from 'vitest';
import { RecentElements } from '../src/editor/recent-elements';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

describe('adaptive element slots', () => {
  it('start as F, Cl, Br, I', () => {
    expect(new RecentElements().dynamic()).toEqual(['F', 'Cl', 'Br', 'I']);
  });
  it('move frequently used elements in and ignore the fixed ones', () => {
    const r = new RecentElements();
    for (let i = 0; i < 3; i++) r.use('Pt');
    r.use('Si');
    for (let i = 0; i < 10; i++) r.use('C');
    expect(r.dynamic().slice(0, 2)).toEqual(['Pt', 'Si']);
    expect(r.dynamic()).toHaveLength(4);
    expect(r.dynamic()).not.toContain('C');
  });
  it('recent habits win over old ones', () => {
    const r = new RecentElements();
    for (let i = 0; i < 5; i++) r.use('B');
    for (let i = 0; i < 30; i++) r.use('Pd');
    for (let i = 0; i < 3; i++) r.use('Fe');
    for (let i = 0; i < 3; i++) r.use('Cu');
    for (let i = 0; i < 3; i++) r.use('Se');
    expect(r.dynamic()).toContain('Pd');
    expect(r.dynamic()).not.toContain('B');
  });
  it('two-key entry counts only the final symbol', () => {
    const r = new RecentElements();
    r.use('B');
    r.use('Br', true);
    for (let i = 0; i < 4; i++) r.use('Se');
    expect(r.dynamic()).not.toContain('B');
  });
  it('remembers usage across sessions via storage', () => {
    const s = new MemoryStorage();
    const a = new RecentElements(s);
    for (let i = 0; i < 3; i++) a.use('Rh');
    expect(new RecentElements(s).dynamic()[0]).toBe('Rh');
  });
});
