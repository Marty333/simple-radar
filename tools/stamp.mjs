// Puts a fingerprint of the app's CSS and JS on every file address in index.html, so a
// browser can never mix files from two releases. Run before each commit: node tools/stamp.mjs
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

export function stamped() {
  const scripts = readdirSync(new URL('js/', root)).filter(f => f.endsWith('.js')).sort().map(f => `js/${f}`);
  const hash = createHash('sha256');
  for (const path of ['styles.css', ...scripts]) hash.update(path).update(read(path));
  const version = hash.digest('hex').slice(0, 10);

  const imports = Object.fromEntries(scripts.map(p => [`./${p}`, `./${p}?v=${version}`]));
  return read('index.html')
    .replace(/(["'])(styles\.css|js\/[\w-]+\.js)(\?v=\w+)?\1/g, `$1$2?v=${version}$1`)
    .replace(/(<script type="importmap">).*?(<\/script>)/s, `$1${JSON.stringify({ imports })}$2`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('index.html', root), stamped());
}
