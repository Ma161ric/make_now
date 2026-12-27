/**
 * Builds and tests the public demo (npm run build:demo, npm run test:demo).
 * Same app, but everything outside the browser is swapped for the stand-ins in demo/.
 */
import { copyFileSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const demo = (file: string) => path.resolve(__dirname, 'demo', file);
const outDir = path.resolve(__dirname, 'dist-demo');
// the browser itself blocks every request to another address
const CSP = "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'";

export default defineConfig({
  base: '/make_now/',
  plugins: [
    react(),
    {
      name: 'dayflow-demo',
      transformIndexHtml: {
        order: 'pre',
        handler: (html) => ({
          html: html
            .replace('/src/main.tsx', '/demo/main.ts')
            .replace('<title>DayFlow</title>', '<title>DayFlow Demo</title>')
            .replace(/\s*<link rel="manifest"[^>]*>/, ''),
          tags: [
            { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
            { tag: 'meta', attrs: { name: 'description', content: 'DayFlow ausprobieren: Tagesplaner mit Beispieldaten, ohne Konto.' }, injectTo: 'head' },
          ],
        }),
      },
      // GitHub Pages serves 404.html for unknown addresses: /today and the others work on reload
      closeBundle: () => copyFileSync(path.join(outDir, 'index.html'), path.join(outDir, '404.html')),
    },
  ],
  define: {
    'import.meta.env.VITE_DEMO': '"1"',
    'process.env.APP_URL': '""',
    'process.env.APPCHECK_ENFORCE': '""',
    'process.env.OAUTH_STATE_SECRET': '""',
    'process.env.FIREBASE_SERVICE_ACCOUNT': '""',
    ...Object.fromEntries(['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID', 'STORAGE_BUCKET', 'MESSAGING_SENDER_ID'].map((k) => [`import.meta.env.VITE_FIREBASE_${k}`, '"demo"'])),
    'import.meta.env.VITE_APPCHECK_SITE_KEY': '""',
    'import.meta.env.VITE_API_URL': '""',
  },
  resolve: {
    alias: [
      { find: /^firebase\/(app|auth|firestore|app-check)$/, replacement: demo('stand-ins/firebase-client.ts') },
      { find: /^firebase-admin\/(app|auth|firestore|app-check)$/, replacement: demo('stand-ins/firebase-admin.ts') },
      { find: 'node:crypto', replacement: demo('stand-ins/node-crypto.ts') },
      { find: /^.*\/_lib\/webpush\.js$/, replacement: demo('stand-ins/webpush.ts') },
      { find: '@vercel/analytics/react', replacement: demo('stand-ins/analytics.ts') },
      { find: '@make-now/core', replacement: path.resolve(__dirname, '../../packages/core/src') },
    ],
  },
  build: { outDir, emptyOutDir: true, target: 'es2022' },
  server: { port: 5199, strictPort: true, host: '127.0.0.1' },
  test: { include: ['demo/**/*.test.ts'], environment: 'node' },
});
