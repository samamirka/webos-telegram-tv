import { defineConfig, type Plugin } from 'vite';
import legacy from '@vitejs/plugin-legacy';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * webOS packaged apps are loaded from `file://`, where Chromium blocks
 * `<script type="module">` (CORS). We build only the legacy (SystemJS) bundle
 * and then rewrite the generated HTML so that the classic polyfill + entry
 * scripts run without the `nomodule` guard (Chrome 79+ would skip them).
 *
 * Classic scripts loaded from the same directory do work under file://,
 * which is exactly what a packaged webOS app needs.
 */
function webosFileProtocolFix(): Plugin {
  return {
    name: 'webos-file-protocol-fix',
    enforce: 'post',
    closeBundle() {
      const indexFile = resolve(process.cwd(), 'dist/index.html');
      let html = readFileSync(indexFile, 'utf8');

      // Drop any modern module scripts / modulepreload links (not usable on file://).
      html = html.replace(/<script\b[^>]*type="module"[^>]*>[\s\S]*?<\/script>/gi, '');
      html = html.replace(/<link\b[^>]*rel="modulepreload"[^>]*>/gi, '');

      // Let the classic SystemJS polyfill + legacy entry run in modern browsers too.
      html = html.replace(/\snomodule(?:="")?/gi, '');
      html = html.replace(/\scrossorigin(?:="[^"]*")?/gi, '');

      writeFileSync(indexFile, html, 'utf8');
      // eslint-disable-next-line no-console
      console.log('[webos] index.html rewritten for file:// (classic SystemJS bundle)');
    },
  };
}

export default defineConfig({
  // webOS serves the app from file:// (or a local server) -> all paths must be relative.
  base: './',
  plugins: [
    legacy({
      targets: ['chrome >= 70', 'safari >= 12'],
      // file:// cannot load ES modules, so emit a classic SystemJS bundle only.
      renderModernChunks: false,
      renderLegacyChunks: true,
      modernPolyfills: false,
      additionalLegacyPolyfills: ['regenerator-runtime/runtime'],
    }),
    webosFileProtocolFix(),
  ],
  define: {
    global: 'globalThis',
  },
  resolve: {
    alias: [
      // GramJS imports several Node built-ins. Only crypto/os/path/util are
      // actually used; lightweight shims keep the TV bundle small.
      { find: /^crypto$/, replacement: resolve(process.cwd(), 'src/shims/crypto.ts') },
      { find: /^node:crypto$/, replacement: resolve(process.cwd(), 'src/shims/crypto.ts') },
      { find: /^os$/, replacement: resolve(process.cwd(), 'src/shims/os.ts') },
      { find: /^node:os$/, replacement: resolve(process.cwd(), 'src/shims/os.ts') },
      { find: /^path$/, replacement: resolve(process.cwd(), 'src/shims/path.ts') },
      { find: /^node:path$/, replacement: resolve(process.cwd(), 'src/shims/path.ts') },
      { find: /^fs$/, replacement: resolve(process.cwd(), 'src/shims/fs.ts') },
      { find: /^node:fs$/, replacement: resolve(process.cwd(), 'src/shims/fs.ts') },
      { find: /^util$/, replacement: resolve(process.cwd(), 'src/shims/util.ts') },
      { find: /^node:util$/, replacement: resolve(process.cwd(), 'src/shims/util.ts') },
      // GramJS pulls in its proxy (socks) and Node session code; both extend EventEmitter.
      { find: /^events$/, replacement: resolve(process.cwd(), 'node_modules/events/events.js') },
      { find: /^node:events$/, replacement: resolve(process.cwd(), 'node_modules/events/events.js') },
    ],
  },
  build: {
    // Chromium 87 = webOS 6.x / webOS Hub 7.x. Babel legacy pass goes lower (Chrome 70).
    target: 'chrome87',
    cssTarget: 'chrome87',
    minify: 'terser',
    sourcemap: false,
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 5000,
    terserOptions: {
      format: { ascii_only: true },
    },
  },
  server: {
    host: true,
    port: 5173,
  },
});
