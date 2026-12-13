import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const resolveModule = createRequire(import.meta.url).resolve
const pdfDir = dirname(resolveModule('pdfjs-dist/package.json'))
const cipherLicense = join(dirname(resolveModule('@noble/ciphers/aes.js')), 'LICENSE')
const pdfAssets = new Map(['cmaps', 'standard_fonts', 'wasm'].flatMap(dir =>
  readdirSync(join(pdfDir, dir)).map(name => ['pdf-assets/' + dir + '/' + name, join(pdfDir, dir, name)] as const)
))

export default defineConfig({
  base:"./",
  cacheDir: '.vite-cache',
  server: {
    host: process.env.TAURI_DEV_HOST,
  },
  optimizeDeps: {
    include: ['react-dom/client'],
  },
  build: {
    outDir: './web-dist',
  },
  plugins: [
    {
      name: 'distribution-notices',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'noble-ciphers-LICENSE.txt', source: readFileSync(cipherLicense) })
        for (const [fileName, file] of Object.entries({
          'LICENSE.txt': '../LICENSE', 'NOTICE.txt': '../NOTICE',
          'pi-LICENSE.txt': 'src/chat/pi/LICENSE', 'pi-NOTICE.md': 'src/chat/pi/NOTICE.md',
        })) {
          this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL(file, import.meta.url)) })
        }
      },
    },
    {
      name: 'pdf-thumbnail-assets',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const path = pdfAssets.get((req.url ?? '').split('?')[0].slice(1))
          if (!path) return next()
          const type = path.endsWith('.wasm') ? 'application/wasm' : path.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'
          res.setHeader('Content-Type', type)
          res.end(readFileSync(path))
        })
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'noble-ciphers-LICENSE.txt', source: readFileSync(cipherLicense) })
        for (const [fileName, path] of pdfAssets) {
          this.emitFile({ type: 'asset', fileName, source: readFileSync(path) })
        }
      },
    },
    tailwindcss(),
    react({ exclude: /\/\.vite-cache\// }),
  ],
})
