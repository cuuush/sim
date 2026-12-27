// Production keeps the same public URLs. Bundle the app and the radio worker
// separately so a cached dependency cannot break a newer parent module.
import { build, transform } from 'esbuild';
import { cp, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buildWiki } from './build_wiki.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = join(root, 'web');
const outdir = join(root, 'out/raw/pages');
const read = (path) => readFile(join(source, path), 'utf8');
// Source-only servers lack the generated wiki. Builds keep all help on the same site.
const localWiki = html => html.replaceAll('href="https://cuuush.github.io/sim/wiki/', 'href="./wiki/');
const html = localWiki(await read('index.html'));
const sheets = /^[ \t]*<link rel="stylesheet" href="\.\/([^"]+\.css)" \/>\r?\n/gm;
const styles = await Promise.all(Array.from(html.matchAll(sheets), ([, path]) => read(path)));
if (!styles.length) throw Error('No stylesheets found in the page');
const options = { minify: true, charset: 'utf8', target: ['es2020', 'safari15.4'], legalComments: 'inline' };
const css = await transform(styles.join('\n'), { ...options, loader: 'css' });
if (/<\/style/i.test(css.code)) throw Error('Cannot inline stylesheet');
// Retain existing asset paths so a cached copy of the previous HTML and
// already-open sessions keep working across a Pages deployment.
await cp(source, outdir, { recursive: true });
const result = await build({
  ...options,
  absWorkingDir: source,
  entryPoints: ['app.mjs', 'engine.mjs'],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  outExtension: { '.js': '.mjs' },
  outdir,
  metafile: true,
});
for (const [file, output] of Object.entries(result.metafile.outputs)) {
  if (output.imports.length) throw Error('Startup bundle has external imports: ' + file);
}
let embedded = false;
const page = html
  .replace('    <link rel="modulepreload" href="./network.mjs" />\n', '')
  .replace(sheets, () => {
    if (embedded) return '';
    embedded = true;
    return '    <style>' + css.code.trim() + '</style>\n';
  });
await writeFile(join(outdir, 'index.html'), page);
await writeFile(join(outdir, 'study.html'), localWiki(await read('study.html')));
await buildWiki(root, outdir);
console.log('Built Forest Mesh in out/raw/pages');
