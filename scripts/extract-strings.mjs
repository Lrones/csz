// Writes the English texts of the user interface to src/i18n/strings.json, the list translators
// work from (docs/localization.md). Run after changing texts: node scripts/extract-strings.mjs
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { stringList } from '../src/i18n/extract.ts';

const root = resolve(import.meta.dirname, '..');
const files = [];
const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.ts')) files.push(p);
  }
};
walk(join(root, 'src'));
const list = stringList([readFileSync(join(root, 'index.html'), 'utf8')], files.sort().map((f) => readFileSync(f, 'utf8')));
writeFileSync(join(root, 'src/i18n/strings.json'), JSON.stringify(list, null, 1) + '\n');
console.log(`${list.length} texts written to src/i18n/strings.json`);
