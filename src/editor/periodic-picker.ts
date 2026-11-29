import { CELLS, type Category } from './periodic';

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

/** Fold-out periodic table for picking any element. Click a tile, or type a symbol and press Enter. */
export class PeriodicPicker {
  private search: HTMLInputElement;
  private info: HTMLElement;
  private tiles = new Map<string, HTMLButtonElement>();

  constructor(
    private readonly root: HTMLElement,
    private readonly onPick: (symbol: string) => void,
  ) {
    this.search = root.querySelector('#periodic-search')!;
    this.info = root.querySelector('#periodic-info')!;
    const grid = root.querySelector('#periodic-grid')!;
    for (const c of CELLS) {
      const t = document.createElement('button');
      t.className = `tile cat-${c.category}`;
      t.style.gridRow = String(c.row >= 9 ? c.row + 1 : c.row); // gap row above the f-block
      t.style.gridColumn = String(c.col);
      t.innerHTML = `<span class="z">${c.number}</span><span class="sym">${c.symbol}</span><span class="w">${c.weight.toFixed(c.weight < 100 ? 3 : 2)}</span>`;
      t.title = `${c.symbol} · Z = ${c.number} · ${LABELS[c.category]}`;
      t.addEventListener('mouseenter', () => this.showInfo(c.symbol));
      t.addEventListener('click', () => this.pick(c.symbol));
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
    this.search.addEventListener('input', () => this.highlight());
    this.search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
      if (e.key === 'Enter') {
        const sym = this.normalised();
        if (this.tiles.has(sym)) this.pick(sym);
      }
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
    this.search.value = '';
    this.highlight();
    this.info.textContent = 'Click an element';
    this.search.focus();
  }

  close(): void {
    this.root.hidden = true;
  }

  private normalised(): string {
    const raw = this.search.value.trim();
    return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  }

  private highlight(): void {
    const q = this.normalised();
    for (const [sym, t] of this.tiles) {
      const match = !q || sym.startsWith(q);
      t.classList.toggle('dim', !match);
      t.classList.toggle('exact', !!q && sym === q);
    }
    if (this.tiles.has(q)) this.showInfo(q);
  }

  private showInfo(symbol: string): void {
    const c = CELLS.find((x) => x.symbol === symbol)!;
    this.info.innerHTML = `<b>${c.symbol}</b> Z = ${c.number} · ${c.weight.toFixed(3)} · ${LABELS[c.category]}`;
  }

  private pick(symbol: string): void {
    this.onPick(symbol);
    this.close();
  }
}
