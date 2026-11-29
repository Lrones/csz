import { allowedValences, element, isMetal } from '../model/elements';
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
  private colorLabel: HTMLElement;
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
    this.colorLabel = root.querySelector('#periodic-color-label')!;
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
    root.querySelector('#periodic-legend')!.innerHTML = (Object.keys(LABELS) as Category[])
      .map((k) => `<span><i class="cat-${k}"></i>${LABELS[k]}</span>`)
      .join('');
    root.querySelector('#periodic-close')!.addEventListener('click', () => this.close());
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
    root.querySelector('#periodic-color-done')!.addEventListener('click', (e) => {
      e.preventDefault();
      this.colorBox.hidden = true;
      this.colorTarget = null;
    });
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
  }

  toggle(): void {
    if (this.root.hidden) this.open();
    else this.close();
  }

  open(): void {
    this.root.hidden = false;
    this.colorBox.hidden = true;
    this.colorTarget = null;
    this.info.textContent = 'Click an element to pick it, hold for more options';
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
    this.colorLabel.textContent = `Colour of ${symbol}`;
    this.colorInput.value = this.colors.get(symbol);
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
    const c = CELLS.find((x) => x.symbol === symbol)!;
    const info = element(symbol);
    const pl = placement(c.number);
    const valences = allowedValences(symbol, 0);
    const mono = info ? `${info.monoisotopic.toFixed(4)} (<sup>${Math.round(info.monoisotopic)}</sup>${symbol})` : '–';
    const where = `period ${pl.period}${pl.group ? `, group ${pl.group}` : ''}, ${pl.block}-block`;
    this.info.innerHTML =
      `<div><b style="color:${this.colors.get(symbol)}">${c.symbol}</b><span class="name">${ELEMENT_NAMES[c.number - 1]}</span> Z = ${c.number} · ${LABELS[c.category]}${isMetal(symbol) ? ' (metal)' : ''}</div>` +
      `<div class="more">Atomic weight ${c.weight.toFixed(3)} · most abundant isotope ${mono} · ${where}` +
      `${valences ? ` · usual valence ${valences.join(', ')}` : ''}</div>`;
  }

  private pick(symbol: string): void {
    this.onPick(symbol);
    this.close();
  }
}
