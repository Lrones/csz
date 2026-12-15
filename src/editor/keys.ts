import { ABBREVIATIONS } from '../model/abbreviations';
import { ELEMENT_ROWS } from '../model/element-data';

export type KeyResult =
  /**
   * Set the target's label: an element symbol or a group abbreviation (`abbr`).
   * `upgrade` = replaces what the previous key of the same word set (C -> Cl, C -> Co -> CO2Me).
   */
  | { type: 'set'; label: string; abbr: boolean; upgrade: boolean }
  /** The letters typed so far only start a longer symbol (e.g. "Z" for Zn, "co2" for CO2Me). */
  | { type: 'pending'; prefix: string };

interface Entry {
  label: string;
  abbr: boolean;
}

/** Abbreviations that win over an element with the same letters (acetyl, not actinium; nitrosyl NO, not nobelium). */
const PREFER_ABBR = new Set(['ac', 'pr', 'no']);

const DICT = new Map<string, Entry>();
// Superheavy elements (Z >= 104) are left out so that quick typing never lands on Cn, Nh, Fl...
for (const [symbol, z] of ELEMENT_ROWS) if (z < 104) DICT.set(symbol.toLowerCase(), { label: symbol, abbr: false });
for (const a of ABBREVIATIONS) {
  const key = a.label.toLowerCase();
  if (!DICT.has(key) || PREFER_ABBR.has(key)) DICT.set(key, { label: a.label, abbr: true });
}
const PREFIXES = new Set<string>();
for (const key of DICT.keys()) for (let i = 1; i < key.length; i++) PREFIXES.add(key.slice(0, i));

/**
 * Hover + key entry of element symbols and group abbreviations. Keys typed in quick succession
 * form one word; every time the word matches a symbol it is applied at once and replaces the
 * previous match: C, l -> Cl; F, e -> Fe; O, M, e -> OMe; C, O, 2, M, e -> CO2Me; T, M, S -> TMS.
 * The editor resets the state whenever the hovered target changes, so an upgrade only
 * ever applies to the atom that received the first key.
 */
export class ElementKeys {
  private word = '';
  private time = 0;
  /** Whether something was already applied for the current word. */
  private applied = false;

  constructor(private readonly timeoutMs = 800) {}

  reset(): void {
    this.word = '';
    this.applied = false;
  }

  press(key: string, now: number): KeyResult | null {
    if (!/^[a-zA-Z0-9]$/.test(key)) {
      this.reset();
      return null;
    }
    const k = key.toLowerCase();
    const continuing = this.word !== '' && now - this.time <= this.timeoutMs;
    const candidate = continuing ? this.word + k : k;
    if (continuing && (DICT.has(candidate) || PREFIXES.has(candidate))) return this.accept(candidate, now);
    // Start a new word with this key (digits never start one).
    this.reset();
    if (/[0-9]/.test(k)) return null;
    return this.accept(k, now);
  }

  private accept(word: string, now: number): KeyResult | null {
    const entry = DICT.get(word);
    const canGrow = PREFIXES.has(word);
    if (!entry && !canGrow) {
      this.reset();
      return null;
    }
    this.word = canGrow ? word : '';
    this.time = now;
    if (!entry) return { type: 'pending', prefix: word.charAt(0).toUpperCase() + word.slice(1) };
    const upgrade = this.applied;
    this.applied = canGrow;
    return { type: 'set', label: entry.label, abbr: entry.abbr, upgrade };
  }
}
