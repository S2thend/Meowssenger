import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base:"./",
  cacheDir: '.vite-cache',
  optimizeDeps: {
    include: ['react-dom/client'],
  },
  build: {
    outDir: './web-dist',
  },
  plugins: [
    tailwindcss(),
    react({ exclude: /\/\.vite-cache\// }),
  ],
})
