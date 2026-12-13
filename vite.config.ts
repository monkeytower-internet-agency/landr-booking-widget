import path from 'node:path'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createDevVersionHandler } from './src/lib/devVersionMiddleware'

const { version } = JSON.parse(readFileSync(path.resolve(__dirname, './package.json'), 'utf-8')) as {
  version: string
}

// landr-70jcy.3: build identity, baked in as __BUILD_ID__ and emitted as /version.json.
const git = (args: string, cwd?: string): string | null => {
  try {
    return execSync(`git ${args}`, { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return null
  }
}
const buildId = process.env.GITHUB_SHA ?? git('rev-parse HEAD') ?? String(Date.now())
const buildTime = new Date().toISOString()

function emitVersionFile(): Plugin {
  return {
    name: 'landr-emit-version',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ buildId, version, builtAt: buildTime }),
      })
    },
    // Dev server: stamp the checkout's live HEAD into index.html (define is frozen at start).
    transformIndexHtml(_html, ctx) {
      if (!ctx.server) return
      const root = ctx.server.config.root
      const live = { buildId: git('rev-parse HEAD', root) ?? buildId, builtAt: git('log -1 --format=%cI', root) ?? buildTime }
      return [{ tag: 'script', injectTo: 'head-prepend', children: `window.__LANDR_BUILD__=${JSON.stringify(live)}` }]
    },
    configureServer(server) {
      const root = server.config.root
      server.middlewares.use(
        createDevVersionHandler({ getHead: () => git('rev-parse HEAD', root), version, builtAt: buildTime }),
      )
    },
  }
}

// Website notes: the panel entry (site-notes.html) has no dynamic imports, so it
// does not need Vite's modulepreload polyfill. Left in, the polyfill becomes a
// chunk shared by both entries and the widget's entry chunk changes.
function panelWithoutPreloadPolyfill(): Plugin {
  return {
    name: 'landr-panel-no-preload-polyfill',
    apply: 'build',
    enforce: 'post',
    transform(code, id) {
      if (!id.endsWith('/site-notes.html')) return
      return code.replace(/import\s+["']vite\/modulepreload-polyfill(?:\.js)?["'];?\n?/g, '')
    },
  }
}

// Website notes, dev server only: /site.js answers with a tiny classic shim that
// loads the loader source as a module, so demo pages (and e2e) use the same
// loader line as customer sites.
function siteJsDevShim(): Plugin {
  return {
    name: 'landr-site-js-dev-shim',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/site.js') return next()
        const host = req.headers.host ?? 'localhost'
        res.setHeader('Content-Type', 'text/javascript')
        res.setHeader('Access-Control-Allow-Origin', '*')
        res.end(
          `;(function(){var s=document.createElement('script');s.type='module';s.src=${JSON.stringify(`http://${host}/src/site/loader.ts`)};document.head.appendChild(s)})()`,
        )
      })
    },
  }
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __BUILD_ID__: JSON.stringify(buildId),
    __BUILD_TIME__: JSON.stringify(buildTime),
  },
  plugins: [react(), tailwindcss(), emitVersionFile(), panelWithoutPreloadPolyfill(), siteJsDevShim()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  // Website notes: the panel iframe is a second HTML entry. It shares no code
  // with index.html (src/panel/** may not import '@/', react or tailwind), so
  // the widget's own entry chunk stays the same. site.js is built separately
  // by vite.site.config.ts.
  build: {
    rollupOptions: {
      input: {
        index: path.resolve(__dirname, 'index.html'),
        siteNotes: path.resolve(__dirname, 'site-notes.html'),
      },
    },
  },
  // Answer on both 127.0.0.1 and localhost: the site-notes e2e opens the demo
  // page on one and loads the widget host from the other (two real origins).
  server: { host: true },
})
