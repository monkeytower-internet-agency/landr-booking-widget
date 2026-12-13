import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import {
  globalShadowRestrictedSyntax,
  sharedResponseMockRestrictedSyntax,
  testFileGlobs,
} from './eslint.footgun-rules.js'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // landr-t0do: playwright config/specs are node-run, not part of the app
  // build (tsconfig.app.json only includes src/) — skip the react-specific
  // rules here rather than pull in eslint-plugin-playwright for 3 files.
  globalIgnores(['dist', 'src/components/ui/**', 'e2e/**', 'playwright.config.ts']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
    // landr-x44uz.3 — js-window-shadow-foot-gun.
    rules: {
      'no-restricted-syntax': ['error', ...globalShadowRestrictedSyntax],
    },
  },
  {
    // Website notes: site.js (src/site) and the panel (src/panel) are their own
    // entries and share no code with the booking widget, so its bundle stays
    // unchanged and site.js stays small.
    files: ['src/site/**/*.ts', 'src/panel/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['@/*', '@/**'], message: 'src/site and src/panel share no code with the widget.' },
            { group: ['react', 'react/*', 'react-dom', 'react-dom/*', 'tailwindcss', 'tailwindcss/*'], message: 'No framework in site.js or the panel.' },
            { group: ['**/lib/*', '**/components/*', '**/api/*'], message: 'src/site and src/panel share no code with the widget.' },
          ],
        },
      ],
    },
  },
  {
    // landr-x44uz.3 — tests: also forbid a shared Response in mockResolvedValue.
    files: testFileGlobs,
    rules: {
      'no-restricted-syntax': [
        'error',
        ...globalShadowRestrictedSyntax,
        ...sharedResponseMockRestrictedSyntax,
      ],
    },
  },
])
