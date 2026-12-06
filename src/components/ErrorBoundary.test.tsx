import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BOOKING_PROGRESS_STORAGE_KEY } from '@/bookingPersistence'
import * as locale from '@/lib/locale'
import { ErrorBoundary } from './ErrorBoundary'

function Boom(): never {
  throw new Error('step exploded')
}

describe('ErrorBoundary', () => {
  const reload = vi.fn()
  let errorSpy: { mock: { calls: unknown[][] }; mockRestore: () => void }

  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('location', { ...window.location, reload })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    errorSpy.mockRestore()
    reload.mockClear()
  })

  it('shows the fallback, reports the error and reloads', () => {
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(errorSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('[landr] widget render failed'))).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('Start over clears stored progress', () => {
    window.sessionStorage.setItem(BOOKING_PROGRESS_STORAGE_KEY, '{}')
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }))
    expect(window.sessionStorage.getItem(BOOKING_PROGRESS_STORAGE_KEY)).toBeNull()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('renders children when nothing throws', () => {
    render(
      <ErrorBoundary>
        <p>fine</p>
      </ErrorBoundary>,
    )
    expect(screen.getByText('fine')).toBeTruthy()
  })

  it.each([
    ['it-IT', 'Ricarica', 'Ricomincia'],
    ['fr_FR', 'Recharger', 'Recommencer'],
    ['de-AT', 'Neu laden', 'Neu starten'],
    ['pt-BR', 'Reload', 'Start over'],
  ])('localises the fallback for %s', (tag, reloadLabel, startOverLabel) => {
    const spy = vi.spyOn(locale, 'browserLocale').mockReturnValue(tag)
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('button', { name: reloadLabel })).toBeTruthy()
    expect(screen.getByRole('button', { name: startOverLabel })).toBeTruthy()
    spy.mockRestore()
  })
})
