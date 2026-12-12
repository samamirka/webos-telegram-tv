import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const roots = ['src', 'index.html', 'README.md', 'package.json', 'public/appinfo.json'];
const files = [];

function walk(path) {
  try {
    const stat = statSync(path);
    if (stat.isDirectory()) {
      for (const name of readdirSync(path)) walk(join(path, name));
    } else if (/\.(ts|css|html|json|md)$/.test(path)) {
      files.push(path);
    }
  } catch {
    /* missing optional file */
  }
}

for (const root of roots) walk(root);

let bad = 0;
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const replacement = (text.match(/\uFFFD/g) || []).length;
  const suspicious = /(?:Ð|Ñ|â€|Ã)/.test(text);
  if (replacement || suspicious) {
    bad++;
    console.log('BAD', file, 'replacement=', replacement, 'suspicious=', suspicious);
  } else {
    console.log('ok ', file, /[А-Яа-яЁё]/.test(text) ? 'cyrillic' : 'ascii');
  }
}
console.log(bad ? `FAILED ${bad}` : 'encoding OK');
process.exit(bad ? 1 : 0);
