/**
 * Website notes panel: picture upload. Size (≤ 20 MB) and type (JPEG, PNG,
 * WebP) are checked first. An upload that did not go through is never retried
 * by itself: she picks the file again. Before uploading, the panel re-reads the
 * note's files from /session; when one with the same name and size is already
 * there (an earlier answer got lost), that file is used instead of a second one.
 */
import type { NoteFile, SiteNote } from '../../contracts/site-notes-protocol'
import type { Api } from './api'

export const MAX_FILE_BYTES = 20 * 1024 * 1024
export const FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export type UploadOutcome =
  | { ok: true; file: NoteFile; reused: boolean }
  | { ok: false; reason: 'tooBig' | 'wrongType' | 'pickAgain' | 'tooMany' | 'gone' }

export interface UploaderDeps {
  api: Api
  /** Make sure the note exists on the server (save it now). */
  ensureNote(noteId: string): Promise<boolean>
  /** Re-read the notes from POST /session; null when that did not go through. */
  refetch(): Promise<SiteNote[] | null>
  maxBytes?: () => number | undefined
}

export function sameFile(f: NoteFile, file: File): boolean {
  if ((f.original_name ?? '') !== file.name.slice(0, 200)) return false
  return f.bytes === undefined || f.bytes === null || f.bytes === file.size
}

export function createUploader(d: UploaderDeps) {
  return {
    async upload(noteId: string, file: File): Promise<UploadOutcome> {
      const max = Math.min(d.maxBytes?.() ?? MAX_FILE_BYTES, MAX_FILE_BYTES)
      if (!FILE_TYPES.includes(file.type)) return { ok: false, reason: 'wrongType' }
      if (file.size > max) return { ok: false, reason: 'tooBig' }
      if (!(await d.ensureNote(noteId))) return { ok: false, reason: 'pickAgain' }
      const notes = await d.refetch()
      const existing = notes?.find((n) => n.id === noteId)?.files?.find((f) => sameFile(f, file))
      if (existing) return { ok: true, file: existing, reused: true }
      const r = await d.api.uploadFile(noteId, file, file.name)
      if (r.ok) return { ok: true, file: r.data.file, reused: false }
      if (r.fail === 'tooLarge') return { ok: false, reason: 'tooBig' }
      if (r.fail === 'wrongType') return { ok: false, reason: 'wrongType' }
      if (r.fail === 'tooMany') return { ok: false, reason: 'tooMany' }
      if (r.fail === 'gone') return { ok: false, reason: 'gone' }
      return { ok: false, reason: 'pickAgain' }
    },
  }
}
