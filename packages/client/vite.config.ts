import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const SERVER = process.env.AETHEL_SERVER ?? 'http://localhost:8787';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/socket.io': { target: SERVER, ws: true, changeOrigin: true },
      '/api': { target: SERVER, changeOrigin: true },
    },
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 2500 },
});
