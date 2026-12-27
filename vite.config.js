import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const offlineAssets = {
  name: 'offline-assets',
  apply: 'build',
  closeBundle() {
    const path = 'dist/sw.js'
    const assets = readdirSync('dist/assets').map((name) => '/assets/' + name)
    const hash = createHash('sha256').update(assets.join()).digest('hex').slice(0, 12)
    const sw = readFileSync(path, 'utf8').replace('krikbuzz-v2', 'krikbuzz-' + hash)
    writeFileSync(path, sw.replace('const assets = []', 'const assets = ' + JSON.stringify(assets)))
  },
}
export default defineConfig({
  plugins: [react(), offlineAssets],
  server: {
    fs: { deny: ['.env', '.env.*', '**/.git/**', '**/data/**', '**/models/**', '**/server/**'] },
  },
})
