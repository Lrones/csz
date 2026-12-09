import { GENERIC_GROUPS, allowedValences, element, isMetal, shownSymbol } from '../model/elements';
import { formatOxidationStates, oxidationStates } from '../model/oxidation-states';
import { CELLS, ELEMENT_NAMES, placement, type Category } from './periodic';

const LABELS: Record<Category, string> = {
  alkali: 'Alkali metals',
  'alkaline-earth': 'Alkaline earth metals',
  transition: 'Transition metals',
  'post-transition': 'Post-transition metals',
  metalloid: 'Metalloids',
  nonmetal: 'Nonmetals',
  halogen: 'Halogens',
  'noble-gas': 'Noble gases',
  lanthanide: 'Lanthanides',
  actinide: 'Actinides',
};

/** Hold time (ms) after which a press opens the half-wheel instead of picking. */
const HOLD_MS = 380;

/**
 * Fold-out periodic table. Symbols are shown in their display colours. A click picks the
 * element; pressing and holding opens a half-wheel above the tile (for now one option,
 * "Color"): drag onto it and release to choose the element's colour.
 */
export class PeriodicPicker {
  private info: HTMLElement;
  private colorBox: HTMLElement;
  private colorInput: HTMLInputElement;
  private wheel: HTMLElement;
  private tiles = new Map<string, HTMLButtonElement>();
  private colorTarget: string | null = null;
  private press: { symbol: string; timer: number; wheel: boolean; over: string | null } | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly onPick: (symbol: string) => void,
    /** Colour of an element as currently drawn, and setting (null = back to default). */
    private readonly colors: { get: (symbol: string) => string; set: (symbol: string, hex: string | null) => void },
  ) {
    this.info = root.querySelector('#periodic-info')!;
    this.colorBox = root.querySelector('#periodic-color')!;
    this.colorInput = root.querySelector('#periodic-color-input')!;
    this.wheel = root.querySelector('#periodic-wheel')!;
    const grid = root.querySelector('#periodic-grid')!;
    for (const c of CELLS) {
      const t = document.createElement('button');
      t.className = `tile cat-${c.category}`;
      t.style.gridRow = String(c.row >= 9 ? c.row + 1 : c.row); // gap row above the f-block
      t.style.gridColumn = String(c.col);
      t.innerHTML = `<span class="z">${c.number}</span><span class="sym">${c.symbol}</span><span class="w">${c.weight.toFixed(c.weight < 100 ? 3 : 2)}</span>`;
      t.title = `${ELEMENT_NAMES[c.number - 1]} (${c.symbol}) · click to pick, hold for options`;
      t.addEventListener('mouseenter', () => {
        if (!this.press) this.showInfo(c.symbol);
      });
      t.addEventListener('pointerdown', (e) => this.onDown(e, c.symbol, t));
      t.addEventListener('pointermove', (e) => this.onMove(e));
      t.addEventListener('pointerup', () => this.onUp());
      t.addEventListener('pointercancel', () => this.endPress());
      t.addEventListener('contextmenu', (e) => e.preventDefault());
      grid.appendChild(t);
      this.tiles.set(c.symbol, t);
    }
    // Markers where the lanthanides and actinides belong.
    for (const [row, text] of [[6, '57–71'], [7, '89–103']] as const) {
      const m = document.createElement('div');
      m.className = 'tile marker';
      m.style.gridRow = String(row);
      m.style.gridColumn = '3';
      m.textContent = text;
      grid.appendChild(m);
    }
    // Generic groups (R, Ar, X, Nu, LG...): a click picks them like an element.
    const generic = root.querySelector('#periodic-generic');
    if (generic) {
      generic.innerHTML = '<span class="periodic-generic-title">Generic groups</span>';
      for (const g of GENERIC_GROUPS) {
        // Picked and coloured like an element: click picks, press and hold opens the colour.
        const b = document.createElement('button');
        b.className = 'generic-tile';
        b.innerHTML = `<span class="sym">${shownSymbol(g.el).replace(/\^(\d)/, '<sup>$1</sup>')}</span>`;
        b.title = `${g.title} · click to pick, hold for options`;
        b.addEventListener('mouseenter', () => {
          if (!this.press) this.showInfo(g.el);
        });
        b.addEventListener('pointerdown', (e) => this.onDown(e, g.el, b));
        b.addEventListener('pointermove', (e) => this.onMove(e));
        b.addEventListener('pointerup', () => this.onUp());
        b.addEventListener('pointercancel', () => this.endPress());
        b.addEventListener('contextmenu', (e) => e.preventDefault());
        generic.appendChild(b);
        this.tiles.set(g.el, b);
      }
    }
    root.querySelector('#periodic-legend')!.innerHTML = (Object.keys(LABELS) as Category[])
      .map((k) => `<span><i class="cat-${k}"></i>${LABELS[k]}</span>`)
      .join('');
    // Close on a press outside the table; that press must not also draw on the canvas.
    window.addEventListener('pointerdown', (e) => this.onOutside(e), true);
    // Inside the table, a press away from the colour box closes that box.
    root.addEventListener('pointerdown', (e) => {
      if (!this.colorBox.hidden && !this.colorBox.contains(e.target as Node)) this.closeColor();
    });
    this.colorInput.addEventListener('input', () => {
      if (!this.colorTarget) return;
      this.colors.set(this.colorTarget, this.colorInput.value);
      this.paintSymbols();
    });
    root.querySelector('#periodic-color-reset')!.addEventListener('click', (e) => {
      e.preventDefault();
      if (!this.colorTarget) return;
      this.colors.set(this.colorTarget, null);
      this.colorInput.value = this.colors.get(this.colorTarget);
      this.paintSymbols();
    });
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!this.colorBox.hidden) this.closeColor();
      else this.close();
    });
  }

  /** Elements outside the table that toggle it themselves (their press is left alone). */
  readonly togglers = new Set<Element>();

  private onOutside(e: PointerEvent): void {
    if (this.root.hidden) return;
    const t = e.target as Node;
    if (this.root.contains(t) || [...this.togglers].some((b) => b.contains(t))) return;
    this.close();
    e.preventDefault();
    e.stopPropagation();
    // Swallow the rest of this press as well (mouse events and click).
    const swallow = (ev: Event) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    const types = ['pointerup', 'mousedown', 'mouseup', 'click', 'contextmenu'];
    for (const type of types) window.addEventListener(type, swallow, true);
    const release = () => {
      for (const type of types) window.removeEventListener(type, swallow, true);
    };
    window.addEventListener('pointerup', () => setTimeout(release, 0), { capture: true, once: true });
    window.addEventListener('pointercancel', release, { capture: true, once: true });
  }

  private closeColor(): void {
    this.colorBox.hidden = true;
    this.colorTarget = null;
  }

  toggle(): void {
    if (this.root.hidden) this.open();
    else this.close();
  }

  open(): void {
    this.root.hidden = false;
    this.colorBox.hidden = true;
    this.colorTarget = null;
    this.info.innerHTML = '<div class="hint">Click an element to pick it,<br>hold for more options</div>';
    this.paintSymbols();
    this.root.focus();
  }

  close(): void {
    this.endPress();
    this.root.hidden = true;
  }

  /** Symbols in the colours they are drawn in (element colours, including custom ones). */
  private paintSymbols(): void {
    for (const [sym, t] of this.tiles) (t.querySelector('.sym') as HTMLElement).style.color = this.colors.get(sym);
  }

  // ------------------------------------------------------------ press and hold

  private onDown(e: PointerEvent, symbol: string, tile: HTMLButtonElement): void {
    if (e.button !== 0) return;
    e.preventDefault();
    tile.setPointerCapture(e.pointerId);
    this.endPress();
    const timer = window.setTimeout(() => this.showWheel(tile), HOLD_MS);
    this.press = { symbol, timer, wheel: false, over: null };
  }

  private showWheel(tile: HTMLElement): void {
    if (!this.press) return;
    this.press.wheel = true;
    const r = tile.getBoundingClientRect();
    const box = this.root.getBoundingClientRect();
    this.wheel.style.left = `${r.left + r.width / 2 - box.left}px`;
    this.wheel.style.top = `${r.top - box.top}px`;
    this.wheel.hidden = false;
    this.wheel.querySelectorAll('.seg').forEach((s) => s.classList.remove('over'));
  }

  private onMove(e: PointerEvent): void {
    const p = this.press;
    if (!p?.wheel) return;
    let over: string | null = null;
    for (const seg of this.wheel.querySelectorAll<SVGPathElement>('.seg')) {
      const r = seg.getBoundingClientRect();
      const hit = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      seg.classList.toggle('over', hit);
      if (hit) over = seg.dataset.option ?? null;
    }
    p.over = over;
  }

  private onUp(): void {
    const p = this.press;
    if (!p) return;
    this.endPress();
    if (!p.wheel) this.pick(p.symbol);
    else if (p.over === 'color') this.openColor(p.symbol);
  }

  private endPress(): void {
    if (this.press) window.clearTimeout(this.press.timer);
    this.press = null;
    this.wheel.hidden = true;
  }

  private openColor(symbol: string): void {
    this.colorTarget = symbol;
    this.colorInput.value = this.colors.get(symbol);
    // Small box right under the element's tile.
    const r = this.tiles.get(symbol)!.getBoundingClientRect();
    const box = this.root.getBoundingClientRect();
    this.colorBox.style.left = `${r.left + r.width / 2 - box.left}px`;
    this.colorBox.style.top = `${r.bottom - box.top + 4}px`;
    this.colorBox.hidden = false;
    this.showInfo(symbol);
    // Open the system colour chooser right away where the browser allows it.
    try {
      this.colorInput.showPicker?.();
    } catch {
      this.colorInput.focus();
    }
  }

  private showInfo(symbol: string): void {
    const c = CELLS.find((x) => x.symbol === symbol);
    if (!c) {
      const g = GENERIC_GROUPS.find((x) => x.el === symbol);
      this.info.innerHTML =
        `<div class="title"><b style="color:${this.colors.get(symbol)}">${shownSymbol(symbol).replace(/\^(\d)/, '<sup>$1</sup>')}</b><span class="name">generic group</span></div>` +
        `<div>${g?.title ?? ''}</div><div>No hydrogens, no mass, no SMILES</div>`;
      return;
    }
    const info = element(symbol);
    const pl = placement(c.number);
    const valences = allowedValences(symbol, 0);
    const ox = oxidationStates(symbol);
    const mono = info ? `${info.monoisotopic.toFixed(4)} (<sup>${Math.round(info.monoisotopic)}</sup>${symbol})` : '–';
    const where = `period ${pl.period}${pl.group ? `, group ${pl.group}` : ''}, ${pl.block}-block`;
    this.info.innerHTML =
      `<div class="title"><b style="color:${this.colors.get(symbol)}">${c.symbol}</b><span class="name">${ELEMENT_NAMES[c.number - 1]}</span></div>` +
      `<div>Z = ${c.number} · ${LABELS[c.category]}${isMetal(symbol) ? ' (metal)' : ''}</div>` +
      `<div>Atomic weight ${c.weight.toFixed(3)} · ${where}</div>` +
      `<div>Most abundant isotope ${mono}</div>` +
      `${ox.length ? `<div>Common oxidation states ${formatOxidationStates(ox)}</div>` : ''}` +
      `${valences ? `<div>Usual valence ${valences.join(', ')}</div>` : ''}`;
  }

  private pick(symbol: string): void {
    this.onPick(symbol);
    this.close();
  }
}
