import { resolve } from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

const root = resolve(import.meta.dirname, 'src/client');
const server = `http://127.0.0.1:${process.env.PORT ?? 3000}`;

export default defineConfig({
  root,
  plugins: [
    svelte({ configFile: false }),
    {
      // Trong production, server Hono ánh xạ /host tới host.html.
      name: 'dev-host-route',
      configureServer(vite) {
        vite.middlewares.use((req, _res, next) => {
          if (req.url === '/host') req.url = '/host.html';
          next();
        });
      },
    },
  ],
  html: { cspNonce: '__CSP_NONCE__' },
  server: {
    // Viết dạng object để Vite giữ nguyên header Host; dạng chuỗi sẽ đổi Host và bị server
    // từ chối vì không khớp Origin.
    proxy: { '/api': { target: server }, '/socket.io': { target: server, ws: true } },
  },
  build: {
    outDir: resolve(import.meta.dirname, 'dist/client'),
    emptyOutDir: true,
    // CSP chặn font dạng data:, nên mọi asset đều là file riêng.
    assetsInlineLimit: 0,
    // kit.html chỉ phục vụ lúc dev, không có trong bản build.
    rolldownOptions: { input: [resolve(root, 'index.html'), resolve(root, 'host.html')] },
  },
});
