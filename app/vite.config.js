import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vite'
import { manual } from './manual.plugin.js'

// During `npm run dev` the UI talks to a local PocketBase (see README: pocketbase serve --http 127.0.0.1:8090).
const PB = process.env.VITE_PB_PROXY || 'http://127.0.0.1:8090'

// dist/sw.js: src/sw.js with the list of files of this build (see there)
const offlineCopy = () => ({
  name: 'ecs-offline-copy', apply: 'build',
  closeBundle() {
    const dist = path.resolve(__dirname, 'dist')
    const files = fs.readdirSync(dist, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
      .map((f) => '/' + path.relative(dist, path.join(f.parentPath ?? f.path, f.name)).split(path.sep).join('/')).filter((f) => f !== '/sw.js' && f !== '/index.html').sort()
    const hash = createHash('sha256')
    for (const f of ['/index.html', ...files]) hash.update(f).update(fs.readFileSync(path.join(dist, f)))
    const src = fs.readFileSync(path.resolve(__dirname, 'src/sw.js'), 'utf8')
    fs.writeFileSync(path.join(dist, 'sw.js'), src.replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(['/', ...files])))
  },
})

export default defineConfig({
  logLevel: 'error',
  plugins: [react(), manual(), offlineCopy()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  server: {
    fs: { allow: ['..'] },        // docs/ for the manual
    proxy: { '/api': { target: PB, changeOrigin: true } },
  },
  build: { outputDir: undefined, chunkSizeWarningLimit: 2500 },
})
