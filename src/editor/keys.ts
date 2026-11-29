import { element } from '../model/elements';

/** Superheavy elements (Z >= 104) are left out so that quick typing never lands on Cn, Nh, Fl... */
const isElementSymbol = (s: string) => {
  const e = element(s);
  return !!e && e.number < 104;
};

export type KeyResult =
  /** Set the target to this element. `upgrade` = replaces the one-letter element just set (C -> Cl). */
  | { type: 'set'; el: string; upgrade: boolean }
  /** First letter of a two-letter symbol without a one-letter element (e.g. "Z" for Zn). */
  | { type: 'pending'; prefix: string };

const TWO_LETTER_PREFIXES = new Set<string>();
for (const a of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
  for (const b of 'abcdefghijklmnopqrstuvwxyz') if (isElementSymbol(a + b)) TWO_LETTER_PREFIXES.add(a);
}

/**
 * Hover + key element entry. One letter sets the element at once; a second letter
 * typed quickly afterwards upgrades it to a two-letter symbol (C, l -> Cl; B, r -> Br; F, e -> Fe).
 * The editor resets the state whenever the hovered target changes, so an upgrade only
 * ever applies to the atom that received the first letter.
 */
export class ElementKeys {
  private pending: { first: string; time: number; applied: boolean } | null = null;

  constructor(private readonly timeoutMs = 800) {}

  reset(): void {
    this.pending = null;
  }

  get pendingPrefix(): string | null {
    return this.pending && !this.pending.applied ? this.pending.first : null;
  }

  press(key: string, now: number): KeyResult | null {
    if (!/^[a-zA-Z]$/.test(key)) {
      this.pending = null;
      return null;
    }
    const p = this.pending;
    if (p && now - p.time <= this.timeoutMs) {
      const two = p.first + key.toLowerCase();
      if (isElementSymbol(two)) {
        this.pending = null;
        return { type: 'set', el: two, upgrade: p.applied };
      }
    }
    const first = key.toUpperCase();
    const canContinue = TWO_LETTER_PREFIXES.has(first);
    if (isElementSymbol(first)) {
      this.pending = canContinue ? { first, time: now, applied: true } : null;
      return { type: 'set', el: first, upgrade: false };
    }
    if (canContinue) {
      this.pending = { first, time: now, applied: false };
      return { type: 'pending', prefix: first };
    }
    this.pending = null;
    return null;
  }
}
