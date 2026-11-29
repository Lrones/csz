/**
 * Element toolbar slots: H, C, N, O, S, P are fixed; four more slots follow what the user
 * actually draws (exponentially decayed usage, so recent habits win). Starts as F, Cl, Br, I.
 * Only element symbols are counted - never structures - and they stay in this browser.
 */
export const FIXED_ELEMENTS = ['H', 'C', 'N', 'O', 'S', 'P'] as const;
export const DEFAULT_DYNAMIC = ['F', 'Cl', 'Br', 'I'];
export const DYNAMIC_SLOTS = 4;

const DECAY = 0.92;
const STORAGE_KEY = 'csz.elementUsage.v1';

export interface Storage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export class RecentElements {
  private scores: Record<string, number>;
  private before: Record<string, number> | null = null;

  constructor(private readonly storage?: Storage) {
    this.scores = this.load() ?? Object.fromEntries(DEFAULT_DYNAMIC.map((el, i) => [el, 0.5 - i * 0.01]));
  }

  /**
   * Records one use of an element. `replacesLast` undoes the previous record first
   * (two-key entry: "B" then "r" counts only Br).
   */
  use(el: string, replacesLast = false): void {
    if (replacesLast && this.before) this.scores = this.before;
    this.before = { ...this.scores };
    if ((FIXED_ELEMENTS as readonly string[]).includes(el)) return;
    for (const k of Object.keys(this.scores)) {
      this.scores[k] *= DECAY;
      if (this.scores[k] < 0.01) delete this.scores[k];
    }
    this.scores[el] = (this.scores[el] ?? 0) + 1;
    this.save();
  }

  /** The four adaptive slots, most used first, padded with the defaults. */
  dynamic(): string[] {
    const ranked = Object.entries(this.scores)
      .sort((a, b) => b[1] - a[1])
      .map(([el]) => el);
    for (const el of DEFAULT_DYNAMIC) if (!ranked.includes(el)) ranked.push(el);
    return ranked.slice(0, DYNAMIC_SLOTS);
  }

  private load(): Record<string, number> | null {
    try {
      const raw = this.storage?.getItem(STORAGE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw) as Record<string, number>;
      return typeof data === 'object' && data ? data : null;
    } catch {
      return null;
    }
  }

  private save(): void {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.scores));
    } catch {
      // Storage unavailable (private mode): adapt for this session only.
    }
  }
}
