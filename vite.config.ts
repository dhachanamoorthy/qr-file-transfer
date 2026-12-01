import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

// https://vitejs.dev/config/
export default defineConfig({
  // Phone cameras are only available over HTTPS; the certificate is self-signed
  plugins: [react(), basicSsl()],
  worker: { format: 'es' },
  // The decoder locates its .wasm file itself, so keep Vite from pre-bundling it
  optimizeDeps: { exclude: ['zxing-wasm'] },
  server: {
    port: 3000,
    host: true,
  },
});
