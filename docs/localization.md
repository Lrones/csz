# Localisation

CSZ 1.0 is in English (requirement 36). More languages are planned for later (requirement 37);
the code is prepared so that a language can be added without touching the user interface code.

## How it works

- **The English text is the key** (as in gettext). A language is a catalogue
  `English text → translation`, a JSON object. Missing entries simply show the English text.
- **Fixed texts of the page** (index.html, and menus, tooltips and pop-ups built in code) need
  nothing in the code: with a catalogue loaded, `translatePage()` ([src/i18n/i18n.ts](../src/i18n/i18n.ts))
  swaps every text node and the `title`, `placeholder`, `aria-label`, `label` and `alt`
  attributes whose text is in the catalogue, also in parts of the page added later. The drawing
  itself and values such as SMILES or formulas (`data-no-i18n`) are never touched.
- **Texts with values** go through `t()` with placeholders:
  `t('Your last drawing ({age}) is back', { age })`. The translation keeps `{age}`.
- **Texts defined in lists** (the hotkeys, the help, the examples) are marked with `N_('…')` where
  they are defined and translated with `t()` where they are shown.
- **The help** is written in whole sentences (one paragraph = one text) with a small markup:
  `**bold**`, `[[Key]]`, `[text](https://…)`. Translations keep the markup.

## The list of texts

`src/i18n/strings.json` lists every English text of the interface that the tools can find
(index.html, `t()` and `N_()` calls), sorted. Update it after changing texts:

```sh
node scripts/extract-strings.mjs
```

`test/i18n.test.ts` fails when the list is out of date, so it stays complete.

## Adding a language

1. Copy `src/i18n/strings.json` to a catalogue, e.g. `src/i18n/de.json`, as an object
   `{ "English": "Deutsch", … }` (leave out what is not translated yet).
2. Register it in [src/i18n/locales.ts](../src/i18n/locales.ts):
   `de: () => import('./de.json').then((m) => m.default)`. It is loaded only when chosen.
3. The language is chosen with `?lang=de` in the address or the stored setting `csz.locale.v1`;
   a language menu in Settings comes with the first translation.

## Not yet covered

Status messages built from several parts in code (for example "Opened caffeine.cdxml (ChemDraw
XML).") are still plain English template strings. They need `t()` with placeholders before a
translation can be complete; this is a mechanical change planned together with the first
language. Element names, units and chemical notation (formulas, SMILES, CIP descriptors) are not
translated.
