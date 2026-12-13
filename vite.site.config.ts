import { defineConfig } from 'vite'

/**
 * Website notes: the shared site loader, served as a stable, unhashed
 * `/site.js` from the widget host (short cache, see public/_headers and
 * firebase.json). Customer sites add it only when their inline snippet found a
 * code, so a visitor without a code loads nothing of it.
 *
 * Runs after the main build (`npm run build`) into the same `dist/`. The banner
 * and footer wrap the output in a function scope: sites add the file as a
 * classic `<script>`, where top-level names would otherwise become globals of
 * the customer page. The entry has no imports or exports, so the wrapped ES
 * output is a valid classic script too.
 */
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    copyPublicDir: false,
    target: 'es2019',
    lib: {
      entry: 'src/site/loader.ts',
      formats: ['es'],
      fileName: () => 'site.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        banner: ';(function () {',
        footer: '})();',
      },
    },
  },
})
