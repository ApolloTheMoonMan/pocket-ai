import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ORT = 'node_modules/onnxruntime-web/dist';
const RUNTIME = ['ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm'];

// Host the AI runtime ourselves so the app never depends on a CDN.
mkdirSync('public/ort', { recursive: true });
for (const f of RUNTIME) cpSync(join(ORT, f), join('public/ort', f));

const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

// Lists every built file in the service worker so the whole app is saved for offline use.
const offline = {
  name: 'offline',
  apply: 'build',
  closeBundle() {
    // The bundler emits a second copy of the runtime that is never requested.
    for (const f of walk('dist/assets')) if (f.endsWith('.wasm')) rmSync(f);
    const files = walk('dist').filter((f) => !f.endsWith('sw.js'));
    const hash = createHash('sha256');
    files.forEach((f) => hash.update(f).update(readFileSync(f)));
    const sw = readFileSync('src/sw.js', 'utf8')
      .replace('__VERSION__', hash.digest('hex').slice(0, 12))
      .replace('__FILES__', JSON.stringify(['./', ...files.map((f) => './' + relative('dist', f))]));
    writeFileSync('dist/sw.js', sw);
  },
};

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'safari26', chunkSizeWarningLimit: 2000 },
  plugins: [offline],
});
