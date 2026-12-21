import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const api = process.env.VITE_DEV_API ?? 'http://localhost:4000';
const proxy = {
  '/api': { target: api, changeOrigin: false },
  '/media': { target: api, changeOrigin: false },
  // Game files (same domain, sandboxed) and the 3D menu, served by the local Worker.
  '/g/': { target: api, changeOrigin: false },
  '/s/': { target: api, changeOrigin: false },
  '/p/': { target: api, changeOrigin: false },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: true, proxy },
  preview: { port: 4173, strictPort: true, proxy },
  build: { target: 'es2022', sourcemap: false },
});
