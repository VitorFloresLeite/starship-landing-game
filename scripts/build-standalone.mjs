import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST_DIR = path.join(ROOT, 'dist');
const OUT_FILE = path.join(DIST_DIR, 'starship-reentrada.html');

const MODULES = [
  'src/physics/constants.js',
  'src/physics/atmosphere.js',
  'src/physics/simulation.js',
  'src/physics/autopilot.js',
  'src/render/particles.js',
  'src/render/starshipDraw.js',
  'src/render/homeScene.js',
  'src/render/renderer.js',
  'src/audio/soundEngine.js',
  'src/ui/controls.js',
  'src/ui/hud.js',
  'src/ui/dialogs.js',
  'src/ui/demoOverlay.js',
  'src/main.js',
];

function resolveModId(fromRel, spec) {
  const baseDir = path.posix.dirname(fromRel);
  return path.posix.normalize(path.posix.join(baseDir, spec));
}

function transformModule(relPath, source) {
  const exported = [];
  let code = source;

  // Converte imports ES em desestruturação de __require('...')
  code = code.replace(
    /import\s*\{([\s\S]*?)\}\s*from\s*['"]([^'"]+)['"];?/g,
    (_, specs, target) => {
      const id = resolveModId(relPath, target);
      const cleaned = specs
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => s.replace(/\s+as\s+/g, ': '))
        .join(', ');
      return `const { ${cleaned} } = __require(${JSON.stringify(id)});`;
    }
  );

  // Converte export function nome(...)
  code = code.replace(/export\s+function\s+([A-Za-z0-9_$]+)/g, (_, name) => {
    exported.push(name);
    return `function ${name}`;
  });

  // Converte export const nome = ...
  code = code.replace(/export\s+const\s+([A-Za-z0-9_$]+)/g, (_, name) => {
    exported.push(name);
    return `const ${name}`;
  });

  const exportBlock = exported.length > 0
    ? `\nreturn { ${exported.join(', ')} };`
    : '';

  return `__define(${JSON.stringify(relPath)}, (__require) => {\n${code}${exportBlock}\n});`;
}

function build() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'styles/main.css'), 'utf8');

  const bundledModules = MODULES.map((rel) => {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    return transformModule(rel, src);
  }).join('\n\n');

  const jsBundle = `(() => {
  'use strict';
  const __factories = Object.create(null);
  const __cache = Object.create(null);
  function __define(id, fn) { __factories[id] = fn; }
  function __require(id) {
    if (__cache[id]) return __cache[id];
    const fn = __factories[id];
    if (!fn) throw new Error('Module not found: ' + id);
    const mod = fn(__require);
    __cache[id] = mod;
    return mod;
  }
${bundledModules}
  __require("src/main.js");
})();`;

  // Verifica sintaxe do JS empacotado antes de gerar o HTML final
  fs.mkdirSync(DIST_DIR, { recursive: true });
  const tmpJs = path.join(DIST_DIR, '.bundle-check.js');
  fs.writeFileSync(tmpJs, jsBundle, 'utf8');
  execFileSync(process.execPath, ['--check', tmpJs], { stdio: 'inherit' });
  fs.unlinkSync(tmpJs);

  let outHtml = html
    .replace(
      '<link rel="stylesheet" href="styles/main.css">',
      `<style>\n${css}\n</style>`
    )
    .replace(
      '<script type="module" src="src/main.js"></script>',
      `<script>\n${jsBundle}\n</script>`
    );

  // Garante zero URLs externas (CSP/offline estrito; permite apenas namespace XML SVG estático)
  const extMatches = (outHtml.match(/https?:\/\/[^\s"'<>]+/g) || [])
    .filter((u) => u !== 'http://www.w3.org/2000/svg');
  if (extMatches.length > 0) {
    throw new Error(`External URLs found in standalone bundle: ${extMatches.join(', ')}`);
  }

  fs.writeFileSync(OUT_FILE, outHtml, 'utf8');
  const kb = (Buffer.byteLength(outHtml, 'utf8') / 1024).toFixed(1);
  console.log(`Built ${OUT_FILE} (${kb} KB) — syntax OK, zero external URLs.`);
}

build();
