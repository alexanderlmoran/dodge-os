import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Root = project root (idiomatic Vite): index.html lives here and the whole src/ tree
// is importable, so the web app can share src/util.ts and src/types.ts.
// UI dev server (:5190) proxies /api → the Node API (:4319). See PORTS.md.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5190,
    strictPort: true,
    proxy: { '/api': 'http://localhost:4319', '/photos': 'http://localhost:4319' },
  },
  build: { outDir: 'dist', emptyOutDir: true },
})
