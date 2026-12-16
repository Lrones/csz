// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import indexHtml from '../index.html?raw';
import strings from '../src/i18n/strings.json';
import { extractCalls, extractHtml, stringList } from '../src/i18n/extract';
import { setLocale, t, translatePage, translateTree } from '../src/i18n/i18n';
import { HELP_SECTIONS, quickHelpHtml } from '../src/help';

const sources = import.meta.glob('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

afterEach(() => setLocale('en'));

describe('localisation', () => {
  it('English needs no catalogue and fills placeholders', () => {
    expect(t('Open…')).toBe('Open…');
    expect(t('CSZ {version} ready', { version: '1.0' })).toBe('CSZ 1.0 ready');
  });

  it('a catalogue translates t() texts, keeping placeholders', () => {
    setLocale('de', { 'Your last drawing ({age}) is back': 'Deine letzte Zeichnung ({age}) ist zurück' });
    expect(t('Your last drawing ({age}) is back', { age: '5 min' })).toBe('Deine letzte Zeichnung (5 min) ist zurück');
    expect(t('Not translated')).toBe('Not translated');
  });

  it('translates the fixed texts and attributes of the page, not the drawing or user data', () => {
    document.body.innerHTML = `<button title="Save as .csz">Save .csz <span>Ctrl+S</span></button><input placeholder="Name"><dd data-no-i18n>Name</dd><svg id="canvas"><text>Name</text></svg>`;
    setLocale('de', { 'Save as .csz': 'Als .csz speichern', 'Save .csz': '.csz speichern', Name: 'Name (de)' });
    translateTree(document.body);
    const b = document.querySelector('button')!;
    expect(b.title).toBe('Als .csz speichern');
    expect(b.firstChild!.nodeValue).toBe('.csz speichern ');
    expect(document.querySelector('input')!.placeholder).toBe('Name (de)');
    expect(document.querySelector('dd')!.textContent).toBe('Name');
    expect(document.querySelector('#canvas text')!.textContent).toBe('Name');
  });

  it('keeps translating parts added later', async () => {
    document.body.innerHTML = '<div id="status"></div>';
    setLocale('de', { 'Drawing saved.': 'Zeichnung gespeichert.' });
    translatePage(document);
    document.querySelector('#status')!.textContent = 'Drawing saved.';
    await new Promise((r) => setTimeout(r, 0));
    expect(document.querySelector('#status')!.textContent).toBe('Zeichnung gespeichert.');
    setLocale('en');
    translatePage(document);
  });

  it('the help is written in whole translatable sentences', () => {
    const first = HELP_SECTIONS[0].paragraphs[0];
    setLocale('de', { [first]: 'Übersetzt.' });
    expect(t(first)).toBe('Übersetzt.');
    expect(quickHelpHtml()).toContain('<kbd>');
  });

  it('the extractor finds page texts and t() / N_() calls', () => {
    expect(extractHtml('<button title="Save as .csz">Save .csz <kbd>Ctrl</kbd></button><span>Fe</span>')).toEqual(['Save as .csz', 'Save .csz']);
    expect(extractCalls("t('Hello {name}', { name }); N_(\"Marked\"); x.t(`Tpl`)")).toEqual(['Hello {name}', 'Marked', 'Tpl']);
  });

  it('src/i18n/strings.json is up to date (run node scripts/extract-strings.mjs)', () => {
    const files = Object.keys(sources).sort();
    const fresh = stringList([indexHtml], files.map((f) => sources[f]));
    expect(strings).toEqual(fresh);
    expect(fresh.length).toBeGreaterThan(300);
  });
});
