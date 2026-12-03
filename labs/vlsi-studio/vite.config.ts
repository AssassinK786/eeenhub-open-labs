import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import pkg from './package.json';

export default defineConfig({
  base: './',
  worker: {
    format: 'es',
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'inject-package-version',
      transformIndexHtml(html) {
        return html.replace(/%APP_VERSION%/g, pkg.version);
      },
    },
  ],
});
