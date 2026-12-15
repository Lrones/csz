/**
 * An SVG layer whose content is a list of pieces of SVG text (renderBodyParts). Updating it
 * keeps the elements of pieces that did not change and parses only the new ones, so the page
 * redraws little while one structure of a large drawing is dragged.
 */
const SVG_NS = 'http://www.w3.org/2000/svg';

export class KeyedLayer {
  /** The nodes of each piece now in the layer (a piece can occur more than once). */
  private groups = new Map<string, Node[][]>();

  constructor(private readonly el: SVGGElement) {}

  update(pieces: string[]): void {
    const old = this.groups;
    const order: Node[][] = new Array(pieces.length);
    const fresh: number[] = [];
    for (let i = 0; i < pieces.length; i++) {
      const g = old.get(pieces[i])?.pop();
      if (g) order[i] = g;
      else fresh.push(i);
    }
    if (fresh.length) {
      // All new pieces in one parse, each wrapped so that its nodes can be told apart.
      const tmp = document.createElementNS(SVG_NS, 'g');
      tmp.innerHTML = fresh.map((i) => `<g>${pieces[i]}</g>`).join('');
      const wraps = [...tmp.children];
      fresh.forEach((i, k) => (order[i] = [...wraps[k].childNodes]));
    }
    const next = new Map<string, Node[][]>();
    pieces.forEach((p, i) => {
      const list = next.get(p);
      if (list) list.push(order[i]);
      else next.set(p, [order[i]]);
    });
    this.groups = next;
    if (fresh.length === pieces.length) {
      this.el.replaceChildren(...order.flat());
      return;
    }
    for (const list of old.values()) for (const g of list) for (const n of g) n.parentNode?.removeChild(n);
    // Nodes in the order of the pieces; those already in place stay where they are.
    let ref = this.el.firstChild;
    for (const g of order)
      for (const n of g) {
        if (n === ref) ref = ref.nextSibling;
        else this.el.insertBefore(n, ref);
      }
    while (ref) {
      const n = ref.nextSibling;
      this.el.removeChild(ref);
      ref = n;
    }
  }
}
