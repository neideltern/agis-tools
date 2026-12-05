import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Dev: Vite on :5173 proxies data and API to the Python server on :8765.
// Both listen on the local network too, at this computer's IP.
// Build: output goes to ../web/dist, which server.py serves at /.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  server: {
    port: 5173,
    host: true, // also on the local network; Vite prints the Network address
    proxy: { '/api': 'http://127.0.0.1:8765', '/data': 'http://127.0.0.1:8765' },
  },
  build: { outDir: '../web/dist', emptyOutDir: true, chunkSizeWarningLimit: 1000 },
})
