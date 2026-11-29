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

/**
 * Fold-out periodic table for picking any element. In colour mode a click selects the element
 * whose colour (for the element-colour scheme) is then edited in the header.
 */
export class PeriodicPicker {
  private info: HTMLElement;
  private colorBox: HTMLElement;
  private colorInput: HTMLInputElement;
  private editBtn: HTMLButtonElement;
  private tiles = new Map<string, HTMLButtonElement>();
  private editing = false;
  private selected: string | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly onPick: (symbol: string) => void,
    /** Colour of an element as currently drawn, and setting (null = back to default). */
    private readonly colors: { get: (symbol: string) => string; set: (symbol: string, hex: string | null) => void },
  ) {
    this.info = root.querySelector('#periodic-info')!;
    this.colorBox = root.querySelector('#periodic-color')!;
    this.colorInput = root.querySelector('#periodic-color-input')!;
    this.editBtn = root.querySelector('#periodic-edit')!;
    const grid = root.querySelector('#periodic-grid')!;
    for (const c of CELLS) {
      const t = document.createElement('button');
      t.className = `tile cat-${c.category}`;
      t.style.gridRow = String(c.row >= 9 ? c.row + 1 : c.row); // gap row above the f-block
      t.style.gridColumn = String(c.col);
      t.innerHTML = `<span class="z">${c.number}</span><span class="sym">${c.symbol}</span><span class="w">${c.weight.toFixed(c.weight < 100 ? 3 : 2)}</span>`;
      t.title = `${c.symbol} · Z = ${c.number} · ${LABELS[c.category]}`;
      t.addEventListener('mouseenter', () => {
        if (!this.editing || !this.selected) this.showInfo(c.symbol);
      });
      t.addEventListener('click', () => (this.editing ? this.select(c.symbol) : this.pick(c.symbol)));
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
    this.editBtn.addEventListener('click', () => this.setEditing(!this.editing));
    this.colorInput.addEventListener('input', () => {
      if (!this.selected) return;
      this.colors.set(this.selected, this.colorInput.value);
      this.paintSymbols();
    });
    root.querySelector('#periodic-color-reset')!.addEventListener('click', (e) => {
      e.preventDefault();
      if (!this.selected) return;
      this.colors.set(this.selected, null);
      this.colorInput.value = this.colors.get(this.selected);
      this.paintSymbols();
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
    this.setEditing(false);
    this.root.focus();
  }

  close(): void {
    this.root.hidden = true;
  }

  private setEditing(on: boolean): void {
    this.editing = on;
    this.selected = null;
    this.root.classList.toggle('editing', on);
    this.editBtn.classList.toggle('active', on);
    this.editBtn.textContent = on ? 'Done' : 'Edit colours';
    this.colorBox.hidden = true;
    for (const t of this.tiles.values()) t.classList.remove('exact');
    this.info.textContent = on ? 'Click an element to change its colour' : 'Click an element';
    this.paintSymbols();
  }

  /** In colour mode the symbols show the colours they are drawn in. */
  private paintSymbols(): void {
    for (const [sym, t] of this.tiles) (t.querySelector('.sym') as HTMLElement).style.color = this.editing ? this.colors.get(sym) : '';
  }

  private select(symbol: string): void {
    this.selected = symbol;
    for (const [sym, t] of this.tiles) t.classList.toggle('exact', sym === symbol);
    this.showInfo(symbol);
    this.colorInput.value = this.colors.get(symbol);
    this.colorBox.hidden = false;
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
