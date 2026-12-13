import { describe, expect, it, vi } from 'vitest'

import { MAX_FILE_BYTES, createUploader } from './upload'
import { draft, fail, fakeApi, ok } from './testkit'

const jpg = (name = 'neu.jpg', size = 10) => new File([new Uint8Array(size)], name, { type: 'image/jpeg' })

function setup(apiOver = {}, notes: ReturnType<typeof draft>[] | null = []) {
  const api = fakeApi(apiOver)
  const deps = { api, ensureNote: vi.fn(async () => true), refetch: vi.fn(async () => notes) }
  return { api, deps, up: createUploader(deps) }
}

describe('upload', () => {
  it('checks type and size first', async () => {
    const { api, up } = setup()
    expect(await up.upload('n1', new File(['x'], 'a.gif', { type: 'image/gif' }))).toEqual({ ok: false, reason: 'wrongType' })
    const big = jpg('big.jpg', 1)
    Object.defineProperty(big, 'size', { value: MAX_FILE_BYTES + 1 })
    expect(await up.upload('n1', big)).toEqual({ ok: false, reason: 'tooBig' })
    expect(api.uploadFile).not.toHaveBeenCalled()
  })

  it('an upload that did not go through is never retried by itself', async () => {
    const { api, up } = setup({ uploadFile: vi.fn(async () => fail(503, 'unreachable')) })
    expect(await up.upload('n1', jpg())).toEqual({ ok: false, reason: 'pickAgain' })
    expect(api.uploadFile).toHaveBeenCalledTimes(1)
  })

  it('reuses a file with the same name and size found after re-reading /session', async () => {
    const existing = { id: 'f9', original_name: 'neu.jpg', bytes: 10 }
    const { api, up } = setup({}, [draft({ id: 'n1', files: [existing] })])
    expect(await up.upload('n1', jpg())).toEqual({ ok: true, file: existing, reused: true })
    expect(api.uploadFile).not.toHaveBeenCalled()
  })

  it('uploads when the re-read shows no matching file', async () => {
    const { api, up } = setup({ uploadFile: vi.fn(async () => ok({ file: { id: 'f2', original_name: 'neu.jpg' } })) }, [
      draft({ id: 'n1', files: [{ id: 'f9', original_name: 'neu.jpg', bytes: 99 }] }),
    ])
    expect(await up.upload('n1', jpg())).toMatchObject({ ok: true, reused: false, file: { id: 'f2' } })
    expect(api.uploadFile).toHaveBeenCalledWith('n1', expect.any(File), 'neu.jpg')
  })

  it('maps 413 / 415 / 429 / 404', async () => {
    for (const [status, f, reason] of [
      [413, 'tooLarge', 'tooBig'],
      [415, 'wrongType', 'wrongType'],
      [429, 'tooMany', 'tooMany'],
      [404, 'gone', 'gone'],
    ] as const) {
      const { up } = setup({ uploadFile: vi.fn(async () => fail(status, f)) })
      expect(await up.upload('n1', jpg())).toEqual({ ok: false, reason })
    }
  })

  it('a note that could not be saved first is not uploaded', async () => {
    const { api, deps, up } = setup()
    deps.ensureNote.mockResolvedValue(false)
    expect(await up.upload('n1', jpg())).toEqual({ ok: false, reason: 'pickAgain' })
    expect(api.uploadFile).not.toHaveBeenCalled()
  })
})
