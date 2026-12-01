import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

const r = (p: string) => resolve(__dirname, p)
const alias = { '@shared': r('src/shared') }

export default defineConfig({
  main: {
    resolve: { alias },
    // Build time, for the "update Electron" reminder (this build's Chromium is at least this old).
    define: { __BUILD_TIME__: JSON.stringify(Date.now()) },
    build: {
      rollupOptions: {
        input: { index: r('src/main/index.ts') },
        external: ['@ghostery/adblocker-electron', 'electron-updater']
      }
    }
  },
  preload: {
    resolve: { alias },
    build: {
      rollupOptions: {
        // Sandboxed preloads must be single CommonJS files that only require 'electron'.
        input: { chrome: r('src/preload/chrome.ts'), internal: r('src/preload/internal.ts') },
        output: { format: 'cjs', entryFileNames: '[name].js' }
      },
      isolatedEntries: true,
      externalizeDeps: false
    }
  },
  renderer: {
    root: r('src/renderer'),
    base: '/',
    resolve: { alias },
    build: {
      minify: true,
      rollupOptions: {
        input: {
          chrome: r('src/renderer/chrome/index.html'),
          overlay: r('src/renderer/overlay/index.html'),
          aipanel: r('src/renderer/aipanel/index.html'),
          newtab: r('src/renderer/pages/newtab/index.html'),
          settings: r('src/renderer/pages/settings/index.html'),
          history: r('src/renderer/pages/history/index.html'),
          bookmarks: r('src/renderer/pages/bookmarks/index.html'),
          downloads: r('src/renderer/pages/downloads/index.html'),
          about: r('src/renderer/pages/about/index.html'),
          reader: r('src/renderer/pages/reader/index.html'),
          sandbox: r('src/renderer/sandbox/index.html')
        }
      }
    }
  }
})
