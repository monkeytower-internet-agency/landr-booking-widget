// @vitest-environment node
/**
 * Which openapi.json scripts/gen-api-types.sh reads: a stale landr-api
 * directory must never replace the synced contracts/openapi.json.
 *
 * The real script runs in a temp repo against a local "landr-api" with its own
 * origin, with a fake `npx` in place of openapi-typescript.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const script = path.join(import.meta.dirname, 'gen-api-types.sh')

let root
let repo
let api
let env

function put(file, text) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}

function git(cwd, ...args) {
  execFileSync('git', ['-C', cwd, ...args], { env, stdio: 'pipe' })
}

function run(extra = {}) {
  const result = spawnSync('bash', [path.join(repo, 'scripts/gen-api-types.sh')], {
    env: { ...env, ...extra },
    encoding: 'utf8',
  })
  return {
    status: result.status,
    stderr: result.stderr,
    schema: readFileSync(path.join(repo, 'contracts/openapi.json'), 'utf8'),
  }
}

/** landr-api with `dev` on origin, while the directory itself holds "local". */
function apiCheckout(dir) {
  const origin = path.join(root, 'origin.git')
  mkdirSync(dir, { recursive: true })
  execFileSync('git', ['init', '--quiet', '--bare', origin], { env })
  git(dir, 'init', '--quiet')
  git(dir, 'remote', 'add', 'origin', origin)
  put(path.join(dir, 'openapi.json'), 'dev')
  git(dir, 'add', 'openapi.json')
  git(dir, 'commit', '--quiet', '-m', 'dev')
  git(dir, 'push', '--quiet', 'origin', 'HEAD:refs/heads/dev')
  put(path.join(dir, 'openapi.json'), 'local')
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'gen-api-types-'))
  repo = path.join(root, 'work/repo')
  api = path.join(root, 'home/Projects/landr/landr-api')

  put(path.join(repo, 'contracts/openapi.json'), 'committed')
  put(path.join(repo, 'src/types/api.gen.ts'), '')
  mkdirSync(path.join(repo, 'scripts'))
  copyFileSync(script, path.join(repo, 'scripts/gen-api-types.sh'))
  put(path.join(root, 'bin/npx'), '#!/bin/sh\necho "// generated"\n')
  chmodSync(path.join(root, 'bin/npx'), 0o755)

  // Built from scratch: CI and LANDR_API_* of the test runner must not leak in.
  env = {
    PATH: `${path.join(root, 'bin')}:${process.env.PATH}`,
    HOME: path.join(root, 'home'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'fixture',
    GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'fixture',
    GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  }
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('gen-api-types.sh schema source', () => {
  it('takes origin/dev, not what the found checkout holds', () => {
    apiCheckout(api)
    const result = run()
    expect(result.status).toBe(0)
    expect(result.schema).toBe('dev')
  })

  it('takes origin/dev of the sibling checkout too', () => {
    apiCheckout(path.join(root, 'work/landr-api'))
    const result = run()
    expect(result.status).toBe(0)
    expect(result.schema).toBe('dev')
  })

  it('fails on a copied tree instead of reading it', () => {
    put(path.join(api, 'openapi.json'), 'stale mirror')
    const result = run()
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('not a git checkout')
    expect(result.schema).toBe('committed')
  })

  it('fails when origin/dev cannot be fetched', () => {
    apiCheckout(api)
    rmSync(path.join(root, 'origin.git'), { recursive: true })
    const result = run()
    expect(result.status).not.toBe(0)
    expect(result.schema).toBe('committed')
  })

  it.each([{ CI: 'true' }, { LANDR_API_SYNC: '0' }])('keeps the committed schema with %o', (extra) => {
    put(path.join(api, 'openapi.json'), 'stale mirror')
    const result = run(extra)
    expect(result.status).toBe(0)
    expect(result.schema).toBe('committed')
  })

  it('copies an explicitly named checkout as it is, also in CI', () => {
    apiCheckout(api)
    const result = run({ CI: 'true', LANDR_API_REPO: api })
    expect(result.status).toBe(0)
    expect(result.schema).toBe('local')
  })
})
