import { Component, type ErrorInfo, type ReactNode } from 'react'
import { allowUnload } from '@/lib/stepHistory'

import { clearStoredProgress } from '@/bookingPersistence'
import { browserLocale } from '@/lib/locale'
import { resolveUiLanguage } from '@/lib/strings'

interface Strings {
  title: string
  body: string
  reload: string
  startOver: string
}

const STRINGS: Record<string, Strings> = {
  en: {
    title: 'Something went wrong',
    body: 'The booking form hit an unexpected problem. Reload to pick up where you left off, or start over.',
    reload: 'Reload',
    startOver: 'Start over',
  },
  de: {
    title: 'Da ist etwas schiefgelaufen',
    body: 'Das Buchungsformular hat einen unerwarteten Fehler gemeldet. Lade neu, um weiterzumachen, oder starte von vorn.',
    reload: 'Neu laden',
    startOver: 'Neu starten',
  },
  es: {
    title: 'Algo salió mal',
    body: 'El formulario de reserva encontró un error inesperado. Recarga para continuar o empieza de nuevo.',
    reload: 'Recargar',
    startOver: 'Empezar de nuevo',
  },
  tr: {
    title: 'Bir şeyler ters gitti',
    body: 'Rezervasyon formunda beklenmedik bir hata oluştu. Devam etmek için sayfayı yenile ya da baştan başla.',
    reload: 'Yenile',
    startOver: 'Baştan başla',
  },
  it: {
    title: 'Qualcosa è andato storto',
    body: 'Il modulo di prenotazione ha riscontrato un errore imprevisto. Ricarica per continuare da dove eri rimasto, oppure ricomincia.',
    reload: 'Ricarica',
    startOver: 'Ricomincia',
  },
  fr: {
    title: 'Une erreur est survenue',
    body: 'Le formulaire de réservation a rencontré une erreur inattendue. Rechargez pour reprendre là où vous en étiez, ou recommencez.',
    reload: 'Recharger',
    startOver: 'Recommencer',
  },
}

function strings(): Strings {
  let lang = 'en'
  try {
    lang = resolveUiLanguage(browserLocale())
  } catch {
    // locale lookup must never take the fallback down with it
  }
  return STRINGS[lang] ?? STRINGS.en!
}

/**
 * Top-level render-error fallback: without it a render exception unmounts the
 * whole tree and leaves a blank iframe on the operator's site.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[landr] widget render failed', error, info.componentStack)
  }

  private reload = () => { allowUnload(); window.location.reload() }

  private startOver = () => {
    clearStoredProgress()
    allowUnload()
    window.location.reload()
  }

  render() {
    if (!this.state.failed) return this.props.children
    const s = strings()
    return (
      <div role="alert" style={{ padding: '24px', textAlign: 'center', fontFamily: 'inherit' }}>
        <h2 style={{ margin: '0 0 8px' }}>{s.title}</h2>
        <p style={{ margin: '0 0 16px' }}>{s.body}</p>
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', flexWrap: 'wrap' }}>
          <button type="button" onClick={this.reload}>
            {s.reload}
          </button>
          <button type="button" onClick={this.startOver}>
            {s.startOver}
          </button>
        </div>
      </div>
    )
  }
}
