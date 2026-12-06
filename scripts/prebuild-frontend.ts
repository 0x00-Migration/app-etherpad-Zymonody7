import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import ejs from 'ejs';
import { build, transform, type Plugin } from 'esbuild';

const rootDir = path.resolve(import.meta.dir, '..');
const srcDir = path.join(rootDir, 'src');
const staticDir = path.join(srcDir, 'static');
const prebuiltDir = path.join(staticDir, 'prebuilt');
const minifiedDir = path.join(prebuiltDir, 'minified');

const fontUrlPattern = /\.(ttf|otf|woff2?|eot)(\?.*)?$/i;

const externalFonts = (entryDir: string): Plugin => ({
  name: 'external-fonts',
  setup: (b) => {
    const root = new URL('http://url.invalid/');
    b.onResolve({ filter: fontUrlPattern }, (args) => {
      const url = URL.parse(args.path, root);
      if (url == null || url.origin !== root.origin || path.isAbsolute(args.path)) {
        return { path: args.path, external: true };
      }
      const rebased = path
        .relative(entryDir, path.resolve(args.resolveDir, args.path))
        .split(path.sep)
        .join('/');
      return { path: rebased, external: true };
    });
  },
});

async function buildBootstrap(templateName: string, outName: string) {
  const tplPath = path.join(srcDir, 'templates', templateName);
  const tplContent = await fsp.readFile(tplPath, 'utf8');
  const rendered = ejs.render(tplContent, {
    pluginModules: [],
    settings: {
      randomVersionString: 'prebuilt',
      cookie: { prefix: '' },
    },
  });

  const resolveDir = path.join(rootDir, 'var', 'js');
  await fsp.mkdir(resolveDir, { recursive: true });

  const result = await build({
    stdin: {
      contents: rendered,
      resolveDir,
      loader: 'js',
    },
    alias: {
      'ep_etherpad-lite': srcDir,
      'ep_etherpad-lite/static/js/browser': path.join(srcDir, 'static/js/vendors/browser'),
      'ep_etherpad-lite/static/js/nice-select': path.join(srcDir, 'static/js/vendors/nice-select'),
    },
    nodePaths: [path.join(rootDir, 'node_modules')],
    bundle: true,
    minify: true,
    sourcemap: false,
    target: ['es2020'],
    write: false,
  });

  const outPath = path.join(prebuiltDir, outName);
  await fsp.mkdir(path.dirname(outPath), { recursive: true });
  await fsp.writeFile(outPath, result.outputFiles[0].text, 'utf8');
  console.log(`Built ${path.relative(rootDir, outPath)} (${result.outputFiles[0].text.length} bytes)`);
}

async function walkFiles(dir: string): Promise<string[]> {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (full.startsWith(prebuiltDir)) continue;
    if (entry.isDirectory()) {
      results.push(...(await walkFiles(full)));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

async function prebuildStaticAssets() {
  const files = await walkFiles(staticDir);
  let cssCount = 0;
  let jsCount = 0;

  for (const file of files) {
    const rel = path.relative(staticDir, file);
    if (rel.startsWith('js/') && !rel.startsWith('js/vendors/')) {
      // Only browser-loaded /static/js/ files like require-kernel.js or vendors need minification,
      // but let's skip server/ts files in static/js/ to keep prebuild small and fast,
      // except .js files directly needed at runtime.
      if (!file.endsWith('.js')) continue;
    }
    if (rel.startsWith('vendor/')) continue;

    const outPath = path.join(minifiedDir, rel);
    if (file.endsWith('.css')) {
      const realEntry = await fsp.realpath(file);
      const res = await build({
        entryPoints: [realEntry],
        minify: true,
        bundle: true,
        plugins: [externalFonts(path.dirname(realEntry))],
        loader: {
          '.jpg': 'dataurl',
          '.png': 'dataurl',
          '.gif': 'dataurl',
          '.svg': 'dataurl',
        },
        write: false,
      });
      await fsp.mkdir(path.dirname(outPath), { recursive: true });
      await fsp.writeFile(outPath, res.outputFiles[0].text, 'utf8');
      cssCount++;
    } else if (file.endsWith('.js')) {
      const code = await fsp.readFile(file, 'utf8');
      await fsp.mkdir(path.dirname(outPath), { recursive: true });
      try {
        const res = await transform(code, { minify: true });
        await fsp.writeFile(outPath, res.code, 'utf8');
      } catch {
        await fsp.writeFile(outPath, code, 'utf8');
      }
      jsCount++;
    }
  }
  console.log(`Pre-minified ${cssCount} CSS files and ${jsCount} JS files into ${path.relative(rootDir, minifiedDir)}`);
}

async function main() {
  await fsp.rm(prebuiltDir, { recursive: true, force: true });
  await fsp.mkdir(prebuiltDir, { recursive: true });

  await buildBootstrap('padBootstrap.js', 'padbootstrap.min.js');
  await buildBootstrap('timeSliderBootstrap.js', 'timesliderbootstrap.min.js');
  await buildBootstrap('indexBootstrap.js', 'indexbootstrap.min.js');
  await prebuildStaticAssets();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
