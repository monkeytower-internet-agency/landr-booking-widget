/**
 * Website notes panel (site-notes.html on the widget host, an iframe inside
 * the note card on the customer's page): the file button and the upload line.
 * Everything else the customer sees is drawn by the page.
 */
import type { SiteNote, UiLang } from '../../contracts/site-notes-protocol'
import { apiBase } from './api'
import { createPanel } from './session'
import { panelStrings } from './strings'
import type { PanelStrings } from './strings'
import { FILE_TYPES } from './upload'

const button = document.getElementById('pick') as HTMLButtonElement
const input = document.getElementById('file') as HTMLInputElement
const line = document.getElementById('line') as HTMLParagraphElement
const box = document.getElementById('box') as HTMLDivElement

let t: PanelStrings = panelStrings('de')
let current: SiteNote | null = null

input.accept = FILE_TYPES.join(',')

/** Tell the page how much room the strip needs (posted only to the locked page origin). */
function size() {
  const target = panel.origin()
  if (!target) return
  const height = current ? Math.ceil(box.getBoundingClientRect().height) + 4 : 0
  window.parent.postMessage({ t: 'size', height }, target)
}

function show(note: SiteNote | null, lang: UiLang) {
  t = panelStrings(lang)
  document.documentElement.lang = lang
  if (current?.id !== note?.id) line.textContent = ''
  current = note
  box.hidden = !note
  if (note) {
    const hasFile = (note.files ?? []).length > 0
    button.textContent = note.kind === 'page' ? t.attachPicture : hasFile ? t.chooseOther : t.choosePicture
    button.setAttribute('aria-label', button.textContent)
  }
  size()
}

const panel = createPanel({
  win: window,
  doc: document,
  parent: window.parent,
  apiBase: apiBase(),
  onFocus: show,
})

button.addEventListener('click', () => input.click())

input.addEventListener('change', async () => {
  const file = input.files?.[0]
  input.value = ''
  if (!file || !current) return
  button.disabled = true
  line.textContent = t.uploading
  size()
  const out = await panel.pick(file)
  button.disabled = false
  if (!out) line.textContent = t.pickAgain
  else if (out.ok) {
    line.textContent = t.uploaded
    if (current.kind === 'picture') button.textContent = t.chooseOther
  } else line.textContent = t[out.reason === 'gone' ? 'pickAgain' : out.reason]
  size()
})
