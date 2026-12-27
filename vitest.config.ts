import path from 'node:path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// landr-55y09: dates and numbers without an explicit locale follow the machine's
// language, and the suites assert English. The test processes inherit this.
process.env.LC_ALL = 'en_US.UTF-8'

const shared = {
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
}

const sharedTest = {
  environment: 'jsdom',
  globals: true,
  setupFiles: ['./src/test/setup.ts'],
  css: false,
} as const

// `*.tz.test.tsx` files run once per non-UTC browser timezone (the `tz-*`
// projects). They use the forks pool: worker_threads fix their timezone at
// startup and ignore a TZ set later, so only a process-per-file pool honours
// it. Projects do not extend the root test config (`extends: true` would
// MERGE the root `include`, running the whole suite once per timezone).
const TZ_FILES = 'src/**/*.tz.test.tsx'

export default defineConfig({
  ...shared,
  test: {
    projects: [
      {
        ...shared,
        test: {
          ...sharedTest,
          name: 'unit',
          // Prevent vitest from sweeping .claude/worktrees — same fix as dashboard PR #257.
          include: ['src/**/*.test.{ts,tsx}', 'functions/**/*.test.ts', 'scripts/**/*.test.mjs'],
          exclude: ['**/node_modules/**', TZ_FILES],
          // App.test.tsx drives full booking flows; under full-suite load on a
          // shared runner a few of them run close to the 5 s default.
          testTimeout: 15_000,
        },
      },
      ...['Pacific/Auckland', 'America/Los_Angeles'].map((tz) => ({
        ...shared,
        test: {
          ...sharedTest,
          name: `tz-${tz}`,
          include: [TZ_FILES],
          pool: 'forks' as const,
          env: { TZ: tz },
        },
      })),
    ],
  },
})
