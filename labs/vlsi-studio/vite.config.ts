import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import pkg from './package.json';

const YOWASP_YOSYS_FILES = [
  'bundle.js',
  'resources-yosys.js',
  'yosys.core.wasm',
  'yosys.core2.wasm',
  'yosys.core3.wasm',
  'yosys.core4.wasm',
] as const;

const YOWASP_MIME: Record<string, string> = {
  '.js': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
};

/**
 * Serves @yowasp/yosys static runtime assets on demand during dev/preview and copies
 * them into dist/yowasp-yosys/ at build time so the 37MB WASM never enters Vite's
 * Rollup bundle or slows down initial app boot.
 */
function yowaspYosysAssetsPlugin(): Plugin {
  const srcDir = path.resolve(__dirname, 'node_modules/@yowasp/yosys/gen');
  let outDir = path.resolve(__dirname, 'dist');

  const serveMiddleware = (
    req: { url?: string },
    res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (b?: Buffer | string) => void },
    next: () => void
  ) => {
    const cleanUrl = (req.url || '').split('?')[0];
    const marker = '/yowasp-yosys/';
    const idx = cleanUrl.indexOf(marker);
    if (idx === -1) return next();
    const fileName = cleanUrl.slice(idx + marker.length);
    if (!(YOWASP_YOSYS_FILES as readonly string[]).includes(fileName)) return next();
    const fullPath = path.join(srcDir, fileName);
    if (!fs.existsSync(fullPath)) return next();
    const ext = path.extname(fileName);
    res.setHeader('Content-Type', YOWASP_MIME[ext] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    fs.createReadStream(fullPath).pipe(res as unknown as NodeJS.WritableStream);
  };

  return {
    name: 'yowasp-yosys-lazy-assets',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use(serveMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveMiddleware);
    },
    closeBundle() {
      if (!fs.existsSync(srcDir)) return;
      const targetDir = path.join(outDir, 'yowasp-yosys');
      fs.mkdirSync(targetDir, { recursive: true });
      for (const f of YOWASP_YOSYS_FILES) {
        const from = path.join(srcDir, f);
        if (fs.existsSync(from)) {
          fs.copyFileSync(from, path.join(targetDir, f));
        }
      }
      // Emit Apache/cPanel .htaccess so .wasm is served as application/wasm + gzipped (~10.8 MB)
      const htaccess = [
        '# VLSI Studio — WebAssembly MIME & Compression (Apache / cPanel)',
        'AddType application/wasm .wasm',
        '<IfModule mod_deflate.c>',
        '  AddOutputFilterByType DEFLATE application/wasm application/javascript text/javascript text/css text/html',
        '</IfModule>',
        '',
      ].join('\n');
      fs.writeFileSync(path.join(outDir, '.htaccess'), htaccess, 'utf8');
    },
  };
}

export default defineConfig({
  base: './',
  worker: {
    format: 'es',
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/lucide-react')) {
            return 'vendor-lucide';
          }
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    yowaspYosysAssetsPlugin(),
    {
      name: 'inject-package-version',
      transformIndexHtml(html) {
        return html.replace(/%APP_VERSION%/g, pkg.version);
      },
    },
  ],
});
