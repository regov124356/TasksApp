import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(readFileSync('version.txt', 'utf8').trim())
  }
})
