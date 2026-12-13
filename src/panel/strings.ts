/**
 * Website notes panel texts (the strip inside the note card: file button and
 * upload states). Language from the page's hello (`<html lang>`), de fallback.
 * Positive wording only: name the next step.
 */
import { resolveUiLang } from '../../contracts/site-notes-protocol'
import type { UiLang } from '../../contracts/site-notes-protocol'

const de = {
  title: 'Bilder für eure Wünsche',
  choosePicture: 'Neues Bild wählen',
  chooseOther: 'Anderes Bild wählen',
  attachPicture: 'Bild anhängen',
  uploading: 'Bild wird hochgeladen …',
  uploaded: 'Bild ist dabei.',
  tooBig: 'Bitte wählt ein Bild bis 20 MB.',
  wrongType: 'Bitte wählt ein Bild als JPG, PNG oder WebP.',
  pickAgain: 'Bitte wählt das Bild noch einmal.',
  tooMany: 'Für heute sind genug Bilder da. Morgen geht es weiter.',
  connecting: 'Einen Moment …',
}

export type PanelStrings = typeof de

const en: PanelStrings = {
  title: 'Pictures for your wishes',
  choosePicture: 'Pick a new picture',
  chooseOther: 'Pick another picture',
  attachPicture: 'Attach a picture',
  uploading: 'Uploading picture …',
  uploaded: 'Picture added.',
  tooBig: 'Please pick a picture up to 20 MB.',
  wrongType: 'Please pick a JPG, PNG or WebP picture.',
  pickAgain: 'Please pick the picture once more.',
  tooMany: 'That is plenty of pictures for today. Carry on tomorrow.',
  connecting: 'One moment …',
}

const es: PanelStrings = {
  title: 'Imágenes para vuestros deseos',
  choosePicture: 'Elegir imagen nueva',
  chooseOther: 'Elegir otra imagen',
  attachPicture: 'Adjuntar imagen',
  uploading: 'Subiendo imagen …',
  uploaded: 'Imagen añadida.',
  tooBig: 'Elegid una imagen de hasta 20 MB.',
  wrongType: 'Elegid una imagen JPG, PNG o WebP.',
  pickAgain: 'Elegid la imagen una vez más.',
  tooMany: 'Por hoy ya hay muchas imágenes. Mañana seguimos.',
  connecting: 'Un momento …',
}

const fr: PanelStrings = {
  title: 'Images pour vos souhaits',
  choosePicture: 'Choisir une nouvelle image',
  chooseOther: 'Choisir une autre image',
  attachPicture: 'Joindre une image',
  uploading: 'Envoi de l’image …',
  uploaded: 'Image ajoutée.',
  tooBig: 'Choisissez une image de 20 Mo au plus.',
  wrongType: 'Choisissez une image JPG, PNG ou WebP.',
  pickAgain: 'Choisissez l’image encore une fois.',
  tooMany: 'C’est déjà beaucoup d’images pour aujourd’hui. On continue demain.',
  connecting: 'Un instant …',
}

export const PANEL_STRINGS: Record<UiLang, PanelStrings> = { de, en, es, fr }

export function panelStrings(lang?: string | null): PanelStrings {
  return PANEL_STRINGS[resolveUiLang(lang)]
}
