import { passAddressStep } from '@/test/fillBilling'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import type { AvailabilitySlot, FixedDateWindow, Product } from '@/api/types'
import { HttpError } from '@/api/client'
import { DEFAULT_OFFERED_LANGUAGES } from '@/components/booking/participantLanguages'
import App from './App'
import { BOOKING_PROGRESS_STORAGE_KEY } from './bookingPersistence'

const { mocks } = vi.hoisted(() => ({
  mocks: {
    listProducts: vi.fn<
      (slug: string, opts?: { group?: string }) => Promise<Product[]>
    >(),
    listProductGroups: vi.fn(),
    getOperatorSettings: vi.fn(),
    getOperatorServiceRoles: vi.fn(),
    getAvailability: vi.fn<
      (id: string, from: string, to: string) => Promise<AvailabilitySlot[]>
    >(),
    getFixedDateWindows: vi.fn<(id: string) => Promise<FixedDateWindow[]>>(),
    listLocations: vi.fn(),
    // landr-lmudr.12: PickupLocationPicker calls this (place_roles filter),
    // not listLocations, directly.
    listPickupLocationsForOperator: vi.fn(),
    submitBooking: vi.fn(),
    submitStaffBooking: vi.fn(),
    // landr-fn4i / landr-5krc: default {ok:true} so DetailsStep's email-blur
    // handler never hits the real (unconfigured-in-tests) network path.
    requestSubscriptionPerkOtp: vi.fn(),
    // landr-87n9: hotel-flow + price-estimate mocks for the at-hotel
    // back-nav + live-total tests.
    getHotelsForOperator: vi.fn(),
    getHotelRoomsForHotel: vi.fn(),
    estimateBookingPrice: vi.fn(),
    // landr-71kz.10: the product-flow RPC. Default {steps: null} (legacy/no
    // custom-form). Per-test overrides supply a custom_form module to exercise
    // the data path.
    getProductFlow: vi.fn(),
    // landr-otml0.3: ?invite=<token> resolution.
    getInvitePrefill: vi.fn(),
    // landr-frqgv.3: ?c=<token> contact-page re-book prefill.
    getContactPagePrefill: vi.fn(),
    // The "Also available" panel on the date step.
    getProductAlternatives: vi.fn(),
    // The suggestion cards on the review step.
    getProductSuggestions: vi.fn(),
  },
}))

// landr-il9f.2: HttpError is a real class (not just a mock) so the 404 test
// can construct a real instance. Re-export it from the real module while
// keeping all API functions mocked.
vi.mock('@/api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/api/client')>()
  return {
    ...real,
    listProducts: mocks.listProducts,
    listProductGroups: mocks.listProductGroups,
    getOperatorSettings: mocks.getOperatorSettings,
    getOperatorServiceRoles: mocks.getOperatorServiceRoles,
    getAvailability: mocks.getAvailability,
    getFixedDateWindows: mocks.getFixedDateWindows,
    listLocations: mocks.listLocations,
    listPickupLocationsForOperator: mocks.listPickupLocationsForOperator,
    submitBooking: mocks.submitBooking,
    submitStaffBooking: mocks.submitStaffBooking,
    requestSubscriptionPerkOtp: mocks.requestSubscriptionPerkOtp,
    getHotelsForOperator: mocks.getHotelsForOperator,
    getHotelRoomsForHotel: mocks.getHotelRoomsForHotel,
    estimateBookingPrice: mocks.estimateBookingPrice,
    getProductFlow: mocks.getProductFlow,
    getInvitePrefill: mocks.getInvitePrefill,
    getContactPagePrefill: mocks.getContactPagePrefill,
    getProductAlternatives: mocks.getProductAlternatives,
    getProductSuggestions: mocks.getProductSuggestions,
  }
})

// landr-71kz.10: a remote flow whose only middle module is the para42
// declarations custom form (form_key `customer_declarations`, 4 declaration
// checkboxes + a language field). Tests that exercise the pre-review custom-form
// step override getProductFlow with this.
function declarationsFlow() {
  return {
    steps: [
      {
        kind: 'custom_form',
        position: 0,
        form: {
          key: 'customer_declarations',
          version: 1,
          name: 'Eligibility declarations',
          name_localized: null,
          fields: [
            {
              key: 'license_valid',
              field_type: 'checkbox',
              label: 'I have a valid paragliding license.',
              label_localized: null,
              help_text: null,
              help_text_localized: null,
              required: true,
              position: 0,
              options: [{ value: 'yes', label: 'Yes', label_localized: null }],
              validation: null,
              visibility_rule: null,
            },
            {
              key: 'language',
              field_type: 'language',
              label: 'Preferred language',
              label_localized: null,
              help_text: null,
              help_text_localized: null,
              required: true,
              position: 1,
              options: null,
              validation: null,
              visibility_rule: null,
            },
          ],
        },
      },
    ],
  }
}

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    product_id: 'p-1',
    slug: 'p-1',
    name: 'Test Product',
    name_localized: null,
    short_description: null,
    short_description_localized: null,
    description: null,
    product_kind: 'service',
    service_time_shape: 'time_slot',
    is_contiguous: false,
    duration_minutes: 30,
    fixed_start_date: null,
    fixed_end_date: null,
    product_group_id: null,
    group_slug: null,
    group_name: null,
    sort_order: 0,
    sport_subcategory_codes: [],
    location_ids: [],
    needs_pickup: false,
    ...overrides,
  }
}

// landr-il9f.2: the widget resolves operator by opaque ?w=<token>.
// Tests must pass a ?w= param so the app doesn't immediately show the
// landing page. The mock token 'mock-token-abc' stands in for a real
// widget_token (which randomises per db-reset in the real dev env).
const MOCK_TOKEN = 'mock-token-abc'

/**
 * landr-r6e5x.4: the per-participant guide-language step now sits between the
 * middles and the custom-form chain for EVERY product — the API validates
 * `participants[].language` on every public submit, so it cannot be optional.
 * Walk through it with the one-tap "everyone speaks English" shortcut so the
 * tests below keep asserting what they were written to assert.
 *
 * A no-op when the assignment was already restored from the draft (a Back →
 * Forward round-trip), where Continue is enabled on arrival.
 */
async function passLanguageStep() {
  await screen.findByTestId('participant-language-board')
  const submit = screen.getByTestId('language-step-submit') as HTMLButtonElement
  if (!submit.disabled) {
    fireEvent.click(submit)
    return
  }
  // landr-jr30v: the first flag tap ever (no column open yet) now assigns
  // the whole party by itself, so there is no separate "Everyone speaks X"
  // button to click afterwards.
  fireEvent.click(screen.getByTestId('lang-add-en'))
  await waitFor(() =>
    expect(screen.getByTestId('language-step-submit')).toBeEnabled(),
  )
  fireEvent.click(screen.getByTestId('language-step-submit'))
}

/**
 * landr-r6e5x.4: the language step sits between the middles and the
 * custom-form chain, so a Back that used to land upstream now lands there
 * first. One more Back continues to wherever the caller expects to be.
 */
async function backPastLanguageStep() {
  await screen.findByTestId('participant-language-board')
  fireEvent.click(screen.getByTestId('step-back-button'))
}

/**
 * landr-rw8i2: Back from the Review lands on the Address step first. One more
 * Back continues to wherever the caller expects to be.
 */
async function backPastAddressStep() {
  await screen.findByTestId('address-step-submit')
  fireEvent.click(screen.getByTestId('step-back-button'))
}

/** Lets pending timers, effects and renders run. */
async function settle() {
  for (let tick = 0; tick < 5; tick++) {
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
  }
}

/**
 * The operator settings arrive after the first render. Neither the call having
 * been made nor the product list being there says they are on screen.
 */
async function settingsApplied() {
  await waitFor(() => expect(mocks.getOperatorSettings).toHaveBeenCalled())
  await settle()
}

/**
 * A step's history entry is pushed by an effect, which can run after the step is
 * on screen. A Back pressed before that is cancelled by the push (jsdom drops
 * queued traversals on pushState), so let the effect run first.
 */
async function browserBack() {
  await settle()
  window.history.back()
}

describe('App', () => {
  beforeEach(() => {
    // landr-2mgl: start every test with a clean sessionStorage so a funnel
    // snapshot persisted by one test (reload-resilience) never leaks into the
    // next test's fresh mount and restores a stale mid-funnel step.
    window.sessionStorage.clear()
    // Default: a valid token so the booking flow renders.
    window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}`)
    mocks.getOperatorSettings.mockResolvedValue({
      slug: 'para42',
      expose_seats_to_customer: false,
    })
    mocks.getOperatorServiceRoles.mockResolvedValue([])
    // landr-d8rg.4: default to empty groups so existing tests don't trigger
    // pick-category. Tests that need the category flow override this.
    mocks.listProductGroups.mockResolvedValue([])
    mocks.getAvailability.mockResolvedValue([])
    mocks.getFixedDateWindows.mockResolvedValue([])
    mocks.getProductAlternatives.mockResolvedValue([])
    mocks.getProductSuggestions.mockResolvedValue([])
    mocks.listLocations.mockResolvedValue([])
    mocks.listPickupLocationsForOperator.mockResolvedValue([])
    // landr-87n9: safe hotel-flow + estimate defaults so any test that
    // mounts the PriceSidebar / AccommodationStep doesn't hit the real
    // client. Per-test overrides supply richer data where needed.
    mocks.getHotelsForOperator.mockResolvedValue([])
    mocks.getHotelRoomsForHotel.mockResolvedValue([])
    // landr-fn4i / landr-5krc: always answers 202 {ok:true} by contract —
    // see requestSubscriptionPerkOtp's doc for why no test should ever need
    // a different value here.
    mocks.requestSubscriptionPerkOtp.mockResolvedValue({ ok: true })
    // landr-71kz.10: default to no remote flow → legacy plan → no custom-form /
    // declarations step. Tests that exercise the data path override this.
    mocks.getProductFlow.mockResolvedValue({ steps: null })
    mocks.estimateBookingPrice.mockResolvedValue({
      line_items: [],
      operator_total: '0.00',
      hotel_total: '0.00',
      grand_total: '0.00',
      currency: 'EUR',
      applied_rules: [],
    })
  })

  afterEach(async () => {
    // The widget's own Back button calls history.back(), and jsdom delivers the
    // popstate some ticks later. Let it arrive while this test's app is still
    // mounted: unheard, it stays expected in stepHistory and the next test's
    // browser Back is taken for it and ignored.
    await settle()
    vi.clearAllMocks()
  })

  // landr-il9f.2: landing page shown when no ?w= param is present.
  it('shows the generic landing page when no ?w= param is provided', () => {
    window.history.replaceState({}, '', '/')
    render(<App />)
    expect(screen.getByText(/This is the booking-widget host for Landr/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /www\.landr\.de/i })).toBeInTheDocument()
    expect(mocks.getOperatorSettings).not.toHaveBeenCalled()
  })

  // landr-il9f.2: landing page shown when the API returns 404 for the token.
  it('shows the generic landing page when the API returns 404 for the token', async () => {
    mocks.getOperatorSettings.mockRejectedValue(
      new HttpError(404, 'Not Found', '{"detail":"operator not found"}'),
    )
    mocks.listProducts.mockResolvedValue([])
    render(<App />)
    await waitFor(() => {
      expect(screen.getByText(/This is the booking-widget host for Landr/i)).toBeInTheDocument()
    })
  })

  it('resolves operator by ?w=<token> and renders the product list', async () => {
    mocks.listProducts.mockResolvedValue([
      makeProduct({ product_id: 'p-1', slug: 'tandem-classic', name: 'Tandem Classic' }),
      makeProduct({ product_id: 'p-2', slug: 'tandem-long', name: 'Tandem Long' }),
    ])
    render(<App />)
    // landr-il9f.2: token is passed through to getOperatorSettings.
    await waitFor(() => {
      expect(mocks.getOperatorSettings).toHaveBeenCalledWith(MOCK_TOKEN)
    })
    // landr-711: widget no longer renders a "Book with {operator}" H1 —
    // operators own the surrounding HTML and its headings.
    expect(screen.queryByText(/Book with/i)).not.toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByText(/Tandem Classic/i)).toBeInTheDocument()
      expect(screen.getByText(/Tandem Long/i)).toBeInTheDocument()
    })
  })

  it('passes the token to the API calls (?w=<token> → getOperatorSettings + listProducts)', async () => {
    mocks.listProducts.mockResolvedValue([])
    window.history.replaceState({}, '', '/?w=acme-token-xyz')
    render(<App />)
    await waitFor(() => {
      expect(mocks.getOperatorSettings).toHaveBeenCalledWith('acme-token-xyz')
      expect(mocks.listProducts).toHaveBeenCalledWith(
        'acme-token-xyz',
        expect.any(Object),
      )
    })
  })

  // landr-8r6oc.26: the operator's customer_languages decide the UI language
  // once settings resolve; the catalog for it must be in before the settings render.
  it('renders the operator language (tr) after the settings settle', async () => {
    mocks.getOperatorSettings.mockResolvedValue({
      slug: 'para42',
      expose_seats_to_customer: false,
      customer_languages: ['tr'],
    })
    mocks.listProducts.mockResolvedValue([makeProduct()])
    render(<App />)
    expect(await screen.findByRole('radiogroup', { name: 'Katalog düzeni' })).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup', { name: 'Catalogue layout' })).not.toBeInTheDocument()
  })

  // landr-yp8x — operator branding (logo + primary colour) surfaced by
  // GET /api/public/operators/{slug}/settings.
  describe('operator branding (landr-yp8x)', () => {
    it('renders the operator logo when logo_url is set', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: 'https://example.com/logo.png',
        primary_color: '#ff8800',
        name: 'Para42',
      })
      mocks.listProducts.mockResolvedValue([])
      render(<App />)
      await waitFor(() => {
        const logo = screen.getByAltText('Para42') as HTMLImageElement
        expect(logo.src).toBe('https://example.com/logo.png')
      })
    })

    it('landr-otml0.2 D8: hides the logo when widget_show_logo is explicitly false', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: 'https://example.com/logo.png',
        primary_color: null,
        name: 'Para42',
        widget_show_logo: false,
      })
      mocks.listProducts.mockResolvedValue([])
      render(<App />)
      await settingsApplied()
      expect(screen.queryByTestId('widget-logo')).not.toBeInTheDocument()
    })

    it('landr-otml0.2 D8: shows the logo when widget_show_logo is absent (defaults true)', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: 'https://example.com/logo.png',
        primary_color: null,
        name: 'Para42',
      })
      mocks.listProducts.mockResolvedValue([])
      render(<App />)
      await waitFor(() => {
        expect(screen.getByTestId('widget-logo')).toBeInTheDocument()
      })
    })

    it('keeps a screen-reader-only h1 when only the logo shows (landr-qhv5k.2)', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: 'https://example.com/logo.png',
        primary_color: null,
        name: 'Para42',
      })
      mocks.listProducts.mockResolvedValue([])
      render(<App />)
      await waitFor(() => {
        expect(screen.getByTestId('widget-logo')).toBeInTheDocument()
      })
      expect(screen.getByRole('heading', { level: 1, name: 'Para42' })).toHaveClass(
        'sr-only',
      )
    })

    it('does NOT render the operator name when no logo is set (landr-nils — blank, no name fallback)', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: null,
        primary_color: null,
        name: 'Para42',
      })
      mocks.listProducts.mockResolvedValue([])
      render(<App />)
      await settingsApplied()
      // No logo and no operator-written headline/description → the brand
      // header is absent and the name is never shown as a text fallback.
      // landr-qhv5k.2: the name only exists as a screen-reader-only h1.
      expect(screen.getByRole('heading', { level: 1, name: 'Para42' })).toHaveClass(
        'sr-only',
      )
      expect(screen.queryByAltText('Para42')).not.toBeInTheDocument()
    })

    it('applies primary_color as a --primary CSS variable on the widget root', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: null,
        primary_color: '#ff8800',
        name: 'Para42',
      })
      mocks.listProducts.mockResolvedValue([])
      const { container } = render(<App />)
      await waitFor(() => {
        // First child of the test container is the widget's root <div>.
        const root = container.firstElementChild as HTMLElement
        expect(root.style.getPropertyValue('--primary')).toBe('#ff8800')
      })
    })

    it('does not set --primary when primary_color is null (falls back to theme default)', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: null,
        primary_color: null,
        name: 'Para42',
      })
      mocks.listProducts.mockResolvedValue([])
      const { container } = render(<App />)
      await settingsApplied()
      const root = container.firstElementChild as HTMLElement
      expect(root.style.getPropertyValue('--primary')).toBe('')
    })

    // landr-ens5 — the operator's 3-colour theme (brand/accent/background)
    // drives the widget-root CSS vars and supersedes the legacy primary_color.
    it('applies the operator theme as --background/--foreground/--primary on the root', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: null,
        primary_color: null,
        theme: { brand: '#222222', accent: '#1d4ed8', background: '#f5f5f5' },
        name: 'Para42',
      })
      mocks.listProducts.mockResolvedValue([])
      const { container } = render(<App />)
      await waitFor(() => {
        const root = container.firstElementChild as HTMLElement
        expect(root.style.getPropertyValue('--background')).toBe('#f5f5f5')
      })
      const root = container.firstElementChild as HTMLElement
      expect(root.style.getPropertyValue('--foreground')).toBe('#222222')
      expect(root.style.getPropertyValue('--primary')).toBe('#1d4ed8')
    })

    it('theme wins over a set primary_color', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: null,
        primary_color: '#ff8800',
        theme: { brand: '#222222', accent: '#1d4ed8', background: '#f5f5f5' },
        name: 'Para42',
      })
      mocks.listProducts.mockResolvedValue([])
      const { container } = render(<App />)
      await waitFor(() => {
        const root = container.firstElementChild as HTMLElement
        expect(root.style.getPropertyValue('--primary')).toBe('#1d4ed8')
      })
    })

    it('falls back to legacy primary_color → --primary when theme is null', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: null,
        primary_color: '#ff8800',
        theme: null,
        name: 'Para42',
      })
      mocks.listProducts.mockResolvedValue([])
      const { container } = render(<App />)
      await waitFor(() => {
        const root = container.firstElementChild as HTMLElement
        expect(root.style.getPropertyValue('--primary')).toBe('#ff8800')
      })
      const root = container.firstElementChild as HTMLElement
      // legacy path sets ONLY --primary, no canvas/text overrides.
      expect(root.style.getPropertyValue('--background')).toBe('')
      expect(root.style.getPropertyValue('--foreground')).toBe('')
    })
  })

  // landr-nils — operator-configurable copy around the embed: header
  // headline + description (above the widget) and a footer (below it).
  // landr-tkgx8.1 — boot splash (index.html's #landr-boot) and the summary
  // column sitting in a row with the step column, below the header.
  describe('boot splash (landr-tkgx8.1)', () => {
    function mountSplash() {
      const boot = document.createElement('div')
      boot.id = 'landr-boot'
      const logo = document.createElement('img')
      logo.id = 'landr-boot-logo'
      logo.setAttribute('src', '/landr-mark.svg')
      boot.appendChild(logo)
      document.body.prepend(boot)
      return logo
    }
    function deferred<T>() {
      let resolve!: (value: T) => void
      const promise = new Promise<T>((r) => {
        resolve = r
      })
      return { promise, resolve }
    }
    const splash = () => document.getElementById('landr-boot')

    beforeEach(() => {
      window.localStorage.clear()
    })
    afterEach(() => {
      splash()?.remove()
      window.localStorage.clear()
    })

    it('stays up until the product list has loaded, then is removed', async () => {
      mountSplash()
      const products = deferred<Product[]>()
      mocks.listProducts.mockReturnValue(products.promise)
      render(<App />)
      await waitFor(() => expect(mocks.listProductGroups).toHaveBeenCalled())
      await waitFor(() => expect(mocks.getOperatorSettings).toHaveBeenCalled())
      // Settings + groups settled, products still in flight.
      await new Promise((r) => setTimeout(r, 0))
      expect(splash()).not.toBeNull()
      products.resolve([makeProduct({ name: 'Tandem Classic' })])
      await waitFor(() => expect(splash()).toBeNull())
    })

    it('shows the operator logo on the splash and caches it per token', async () => {
      const logo = mountSplash()
      const products = deferred<Product[]>()
      mocks.listProducts.mockReturnValue(products.promise)
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: 'https://example.com/logo.png',
        name: 'Para42',
      })
      render(<App />)
      await waitFor(() =>
        expect(logo.getAttribute('src')).toBe('https://example.com/logo.png'),
      )
      expect(window.localStorage.getItem(`landr:logo:${MOCK_TOKEN}`)).toBe(
        'https://example.com/logo.png',
      )
      products.resolve([])
      await waitFor(() => expect(splash()).toBeNull())
    })

    it('clears the cached logo when the operator has none', async () => {
      mountSplash()
      window.localStorage.setItem(`landr:logo:${MOCK_TOKEN}`, 'https://old/logo.png')
      mocks.listProducts.mockResolvedValue([])
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: null,
      })
      render(<App />)
      await waitFor(() => expect(splash()).toBeNull())
      expect(window.localStorage.getItem(`landr:logo:${MOCK_TOKEN}`)).toBeNull()
    })

    it('?product= + start=dates waits for the date step availability', async () => {
      window.history.replaceState(
        {},
        '',
        `/?w=${MOCK_TOKEN}&product=tandem-classic&start=dates`,
      )
      mountSplash()
      const availability = deferred<AvailabilitySlot[]>()
      mocks.getAvailability.mockReturnValue(availability.promise)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          slug: 'tandem-classic',
          service_time_shape: 'single_date',
          bookable: true,
        }),
      ])
      render(<App />)
      await waitFor(() => expect(mocks.getAvailability).toHaveBeenCalled())
      await new Promise((r) => setTimeout(r, 0))
      expect(splash()).not.toBeNull()
      availability.resolve([])
      await waitFor(() => expect(splash()).toBeNull())
    })

    it('is removed straight away on the landing page', () => {
      window.history.replaceState({}, '', '/')
      mountSplash()
      render(<App />)
      expect(splash()).toBeNull()
    })

    it('puts the header above a row holding only the step column + sidebar', async () => {
      window.history.replaceState(
        {},
        '',
        `/?w=${MOCK_TOKEN}&product=tandem-classic&start=dates`,
      )
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: 'https://example.com/logo.png',
        name: 'Para42',
      })
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          slug: 'tandem-classic',
          service_time_shape: 'single_date',
          bookable: true,
        }),
      ])
      render(<App />)
      const sidebar = await screen.findByTestId('price-sidebar-desktop')
      await settingsApplied()
      const row = screen.getByTestId('widget-step-row')
      // The sidebar's top aligns with the step column, not the logo: both
      // are direct children of the row; the header is outside it.
      expect(sidebar.parentElement).toBe(row)
      expect(screen.getByTestId('widget-step-column').parentElement).toBe(row)
      expect(row.contains(screen.getByTestId('widget-logo'))).toBe(false)
      expect(row.className).toContain('md:flex-row')
      expect(row.parentElement?.className).not.toContain('md:flex-row')
    })
  })

  describe('operator embed text (landr-nils)', () => {
    it('renders the operator headline and description above the widget', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: null,
        primary_color: null,
        name: 'Para42',
        widget_headline: 'Book with us',
        widget_description: 'Subject to our terms & conditions.',
      })
      mocks.listProducts.mockResolvedValue([])
      render(<App />)
      await waitFor(() => {
        expect(screen.getByTestId('widget-headline')).toHaveTextContent(
          'Book with us',
        )
      })
      expect(screen.getByTestId('widget-description')).toHaveTextContent(
        'Subject to our terms & conditions.',
      )
    })

    it('renders the headline alongside the logo when both are set', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: 'https://example.com/logo.png',
        primary_color: null,
        name: 'Para42',
        widget_headline: 'Book with us',
      })
      mocks.listProducts.mockResolvedValue([])
      render(<App />)
      await waitFor(() => {
        expect(screen.getByTestId('widget-logo')).toBeInTheDocument()
      })
      expect(screen.getByTestId('widget-headline')).toHaveTextContent(
        'Book with us',
      )
    })

    it('renders the footer below the widget when widget_footer is set', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: null,
        primary_color: null,
        name: 'Para42',
        widget_footer: '© Para42. VAT ESX1234567Z.',
      })
      mocks.listProducts.mockResolvedValue([])
      render(<App />)
      await waitFor(() => {
        expect(screen.getByTestId('widget-footer')).toHaveTextContent(
          '© Para42. VAT ESX1234567Z.',
        )
      })
    })

    // landr-xtkae.10 — "powered by LANDR" follows the operator's entitlement.
    describe('powered by LANDR (landr-xtkae.10)', () => {
      const base = {
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: null,
        primary_color: null,
        name: 'Para42',
      }

      it('shows the credit line when remove_powered_by is false (Free)', async () => {
        mocks.getOperatorSettings.mockResolvedValue({ ...base, remove_powered_by: false })
        mocks.listProducts.mockResolvedValue([])
        render(<App />)
        const line = await screen.findByTestId('widget-powered-by')
        expect(line).toHaveTextContent('Powered by LANDR')
        expect(within(line).getByRole('link')).toHaveAttribute('href', 'https://www.landr.de')
      })

      it('hides it when remove_powered_by is true (paid / custom package)', async () => {
        mocks.getOperatorSettings.mockResolvedValue({ ...base, remove_powered_by: true })
        mocks.listProducts.mockResolvedValue([])
        render(<App />)
        await settingsApplied()
        expect(screen.queryByTestId('widget-powered-by')).not.toBeInTheDocument()
      })

      it('hides it when the API sends no flag (older API: render as before)', async () => {
        mocks.getOperatorSettings.mockResolvedValue({ ...base })
        mocks.listProducts.mockResolvedValue([])
        render(<App />)
        await settingsApplied()
        expect(screen.queryByTestId('widget-powered-by')).not.toBeInTheDocument()
      })
    })

    it('renders no brand header and no footer when logo + all embed text are unset', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: null,
        primary_color: null,
        name: 'Para42',
        widget_headline: null,
        widget_description: null,
        widget_footer: null,
      })
      mocks.listProducts.mockResolvedValue([])
      render(<App />)
      await settingsApplied()
      expect(screen.queryByTestId('widget-headline')).not.toBeInTheDocument()
      expect(screen.queryByTestId('widget-description')).not.toBeInTheDocument()
      expect(screen.queryByTestId('widget-footer')).not.toBeInTheDocument()
    })
  })

  // landr-rjda — first-page-only gates for header/footer text.
  describe('first-page-only flags (landr-rjda)', () => {
    // Helper: render with the given settings + a product, then return.
    // Stays on pick-product (first step).
    async function renderOnFirstStep(
      settingsOverrides: Record<string, unknown>,
    ) {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        logo_url: null,
        primary_color: null,
        name: 'Para42',
        ...settingsOverrides,
      })
      mocks.listProducts.mockResolvedValue([
        makeProduct({ name: 'Tandem Flight' }),
      ])
      render(<App />)
      // Wait until the product list has loaded (we are on the first step).
      await waitFor(() => screen.getByText('Tandem Flight'))
      await settingsApplied()
    }

    // Helper: navigate to pick-selection (a later step) after rendering.
    async function advancePastFirstStep() {
      fireEvent.click(screen.getByRole('button', { name: /^Tandem Flight/ }))
      const bookBtn = await screen.findByTestId('product-detail-book-cta')
      fireEvent.click(bookBtn)
      // pick-selection is now active (availability loaded by mock).
      await waitFor(() => expect(mocks.getAvailability).toHaveBeenCalled())
    }

    it('headline shown on first step when flag is false (default behaviour)', async () => {
      await renderOnFirstStep({
        widget_headline: 'Book with us',
        widget_headline_first_page_only: false,
      })
      expect(screen.getByTestId('widget-headline')).toBeInTheDocument()
    })

    it('headline shown on first step when flag is true', async () => {
      await renderOnFirstStep({
        widget_headline: 'Book with us',
        widget_headline_first_page_only: true,
      })
      expect(screen.getByTestId('widget-headline')).toBeInTheDocument()
    })

    it('headline hidden on a later step when flag is true', async () => {
      await renderOnFirstStep({
        widget_headline: 'Book with us',
        widget_headline_first_page_only: true,
      })
      await advancePastFirstStep()
      expect(screen.queryByTestId('widget-headline')).not.toBeInTheDocument()
    })

    it('headline visible on a later step when flag is false', async () => {
      await renderOnFirstStep({
        widget_headline: 'Book with us',
        widget_headline_first_page_only: false,
      })
      await advancePastFirstStep()
      expect(screen.getByTestId('widget-headline')).toBeInTheDocument()
    })

    it('description hidden on a later step when flag is true', async () => {
      await renderOnFirstStep({
        widget_description: 'Terms apply.',
        widget_description_first_page_only: true,
      })
      await advancePastFirstStep()
      expect(screen.queryByTestId('widget-description')).not.toBeInTheDocument()
    })

    it('description visible on a later step when flag is false', async () => {
      await renderOnFirstStep({
        widget_description: 'Terms apply.',
        widget_description_first_page_only: false,
      })
      await advancePastFirstStep()
      expect(screen.getByTestId('widget-description')).toBeInTheDocument()
    })

    it('footer hidden on a later step when flag is true', async () => {
      await renderOnFirstStep({
        widget_footer: '© Para42.',
        widget_footer_first_page_only: true,
      })
      await advancePastFirstStep()
      expect(screen.queryByTestId('widget-footer')).not.toBeInTheDocument()
    })

    it('footer visible on a later step when flag is false', async () => {
      await renderOnFirstStep({
        widget_footer: '© Para42.',
        widget_footer_first_page_only: false,
      })
      await advancePastFirstStep()
      expect(screen.getByTestId('widget-footer')).toBeInTheDocument()
    })

    it('header wrapper not rendered when logo absent and all text is first-page-only past first step', async () => {
      await renderOnFirstStep({
        logo_url: null,
        widget_headline: 'Book with us',
        widget_headline_first_page_only: true,
        widget_description: 'Terms apply.',
        widget_description_first_page_only: true,
      })
      await advancePastFirstStep()
      // No empty <header> element should appear.
      expect(document.querySelector('header')).not.toBeInTheDocument()
    })

    it('header wrapper still rendered on a later step when logo present even if all text is first-page-only', async () => {
      await renderOnFirstStep({
        logo_url: 'https://example.com/logo.png',
        widget_headline: 'Book with us',
        widget_headline_first_page_only: true,
      })
      await advancePastFirstStep()
      // Logo is always shown — header must remain.
      expect(screen.getByTestId('widget-logo')).toBeInTheDocument()
      expect(screen.queryByTestId('widget-headline')).not.toBeInTheDocument()
    })
  })

  describe('step machine branching (landr-y9k)', () => {
    async function pickProduct(name: string) {
      await waitFor(() => screen.getByText(name))
      // landr-d8rg.6: the whole product card is the click target (role=button
      // labelled by the product name) — the per-card "Select" button is gone.
      fireEvent.click(screen.getByRole('button', { name: new RegExp('^' + name) }))
      // landr-d8rg.4: card click now shows ProductDetailStep first.
      // Click the Book CTA to enter the existing picker flow.
      const bookBtn = await screen.findByTestId('product-detail-book-cta')
      fireEvent.click(bookBtn)
    }

    it('product_kind=service + service_time_shape=time_slot → AvailabilityPicker', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'time_slot',
          name: 'Tandem Flight',
        }),
      ])
      render(<App />)
      await pickProduct('Tandem Flight')
      await waitFor(() => {
        // AvailabilityPicker renders its own heading; smoke test by looking
        // for the back button + lack of the stub testid.
        expect(
          screen.queryByTestId('shop-coming-soon-stub'),
        ).not.toBeInTheDocument()
        expect(mocks.getAvailability).toHaveBeenCalled()
      })
    })

    it('product_kind=service + service_time_shape=fixed_window → FixedDateWindowPicker', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'fixed_window',
          name: 'SIV Course',
        }),
      ])
      render(<App />)
      await pickProduct('SIV Course')
      await waitFor(() => {
        expect(mocks.getFixedDateWindows).toHaveBeenCalled()
      })
    })

    it('product_kind=service + service_time_shape=days_range → MultiDayStep', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'days_range',
          name: 'Hotel Stay',
        }),
      ])
      render(<App />)
      await pickProduct('Hotel Stay')
      await waitFor(() => {
        expect(screen.getByText(/Pick your dates/i)).toBeInTheDocument()
        expect(mocks.getAvailability).toHaveBeenCalled()
      })
    })

    it('product_kind=service + service_time_shape=single_date → SingleDatePicker', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Equipment Rental',
        }),
      ])
      render(<App />)
      await pickProduct('Equipment Rental')
      await waitFor(() => {
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument()
        expect(mocks.getAvailability).toHaveBeenCalled()
      })
    })

    // landr-xtkae.2: route on the data — a single_date product that carries
    // fixed daily start times gets the day-then-time AvailabilityPicker.
    it('single_date + daily_start_times → AvailabilityPicker (not SingleDatePicker)', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          daily_start_times: ['09:00', '11:00'],
          name: 'Tandem Timed',
        }),
      ])
      render(<App />)
      await pickProduct('Tandem Timed')
      await waitFor(() => {
        expect(mocks.getAvailability).toHaveBeenCalled()
        expect(screen.getByTestId('availability-picker-submit')).toBeInTheDocument()
      })
    })

    // Tapping an "Also available" row switches product and keeps the day,
    // the start time (when the other product has it) and the party; the
    // reverse link on the other product switches back the same way.
    it('switches Tandem -> Action -> Tandem via the panel, carrying day and start time', async () => {
      const day = new Date()
      day.setDate(day.getDate() + 1)
      const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
      const times: Record<string, string[]> = {
        'p-tandem': ['09:00:00', '11:00:00'],
        'p-action': ['11:00:00', '14:00:00'],
      }
      mocks.getAvailability.mockImplementation(async (id: string) =>
        (times[id] ?? []).map((t, i) => ({
          availability_id: `${id}-${i}`,
          date: iso,
          start_time: t,
          end_time: null,
          capacity: 4,
          capacity_reserved: 0,
          available_seats: 4,
          status: 'open',
        })) as AvailabilitySlot[],
      )
      const alt = (id: string, name: string) => ({
        product_id: id,
        slug: id,
        name,
        service_time_shape: 'single_date',
        price_from: '189.00',
        currency: 'EUR',
        available_dates: [iso],
      })
      mocks.getProductAlternatives.mockImplementation(async (id: string) =>
        id === 'p-tandem' ? [alt('p-action', 'Action flight')] : [alt('p-tandem', 'Tandem flight')],
      )
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'p-tandem',
          slug: 'p-tandem',
          service_time_shape: 'single_date',
          daily_start_times: ['09:00', '11:00'],
          name: 'Tandem flight',
        }),
        makeProduct({
          product_id: 'p-action',
          slug: 'p-action',
          service_time_shape: 'single_date',
          daily_start_times: ['11:00', '14:00'],
          name: 'Action flight',
        }),
      ])
      render(<App />)
      await pickProduct('Tandem flight')
      const pickIso = async () => {
        const find = () =>
          Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-day]')).find(
            (b) => {
              const d = new Date(b.dataset.day ?? '')
              return (
                d.getFullYear() === day.getFullYear() &&
                d.getMonth() === day.getMonth() &&
                d.getDate() === day.getDate()
              )
            },
          )
        await waitFor(() => expect(find()).toBeDefined())
        fireEvent.click(find()!)
      }
      await pickIso()
      const times11 = async () =>
        (await screen.findAllByTestId('start-time-option')).find((b) =>
          b.textContent?.startsWith('11:00'),
        )!
      fireEvent.click(await times11())

      fireEvent.click((await screen.findAllByTestId('alternative-row-p-action'))[0]!)
      // Now on Action: same day, 11:00 already chosen, so Continue is live.
      await waitFor(() =>
        expect(mocks.getAvailability).toHaveBeenCalledWith(
          'p-action',
          expect.anything(),
          expect.anything(),
          undefined,
        ),
      )
      await waitFor(() => expect(screen.getByTestId('availability-picker-submit')).toBeEnabled())

      // Back via the reverse link: Action offers Tandem with the same day.
      fireEvent.click((await screen.findAllByTestId('alternative-row-p-tandem'))[0]!)
      await waitFor(() =>
        expect(mocks.getAvailability).toHaveBeenLastCalledWith(
          'p-tandem',
          expect.anything(),
          expect.anything(),
          undefined,
        ),
      )
      await waitFor(() => expect(screen.getByTestId('availability-picker-submit')).toBeEnabled())
    })

    // landr-nj4z0: A (required declarations form) -> "Also available" B ->
    // back to A. The cached flow fetch for A used to return without
    // re-publishing it, so remoteFlow stayed on B, A's declarations step was
    // skipped and the booking 422'd form_responses_required.
    function declarationsSwitchSetup() {
      const day = new Date()
      day.setDate(day.getDate() + 1)
      const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
      mocks.getAvailability.mockImplementation(async (id: string) => [
        {
          availability_id: `${id}-0`,
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        } as AvailabilitySlot,
      ])
      const alt = (id: string, name: string) => ({
        product_id: id,
        slug: id,
        name,
        service_time_shape: 'single_date',
        price_from: '189.00',
        currency: 'EUR',
        available_dates: [iso],
      })
      mocks.getProductAlternatives.mockImplementation(async (id: string) =>
        id === 'p-tandem' ? [alt('p-action', 'Action flight')] : [alt('p-tandem', 'Tandem flight')],
      )
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'p-tandem',
          slug: 'p-tandem',
          service_time_shape: 'single_date',
          name: 'Tandem flight',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
        makeProduct({
          product_id: 'p-action',
          slug: 'p-action',
          service_time_shape: 'single_date',
          name: 'Action flight',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      const pickDay = async () => {
        const find = () =>
          Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-day]')).find(
            (b) => {
              const d = new Date(b.dataset.day ?? '')
              return (
                d.getFullYear() === day.getFullYear() &&
                d.getMonth() === day.getMonth() &&
                d.getDate() === day.getDate()
              )
            },
          )
        await waitFor(() => expect(find()).toBeDefined())
        fireEvent.click(find()!)
      }
      const fillDetails = async () => {
        await waitFor(() =>
          expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
        )
        const setInput = (name: string, value: string) =>
          fireEvent.change(
            document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
            { target: { value } },
          )
        setInput('booker_first_name', 'Pat')
        setInput('booker_last_name', 'Example')
        setInput('booker_email', 'pat@example.com')
        setInput('booker_phone', '+34 600000000')
        fireEvent.click(screen.getByRole('button', { name: /continue/i }))
      }
      return { pickDay, fillDetails }
    }

    it('switching to an alternative and back keeps the original product required form (landr-nj4z0)', async () => {
      const { pickDay, fillDetails } = declarationsSwitchSetup()
      mocks.getProductFlow.mockImplementation(async (_t: string, id: string) =>
        id === 'p-tandem' ? declarationsFlow() : { steps: null },
      )
      render(<App />)
      await pickProduct('Tandem flight')
      await pickDay()
      fireEvent.click((await screen.findAllByTestId('alternative-row-p-action'))[0]!)
      await waitFor(() =>
        expect(mocks.getProductFlow).toHaveBeenCalledWith(MOCK_TOKEN, 'p-action'),
      )
      fireEvent.click((await screen.findAllByTestId('alternative-row-p-tandem'))[0]!)
      await waitFor(() =>
        expect(mocks.getAvailability).toHaveBeenLastCalledWith(
          'p-tandem',
          expect.anything(),
          expect.anything(),
          undefined,
        ),
      )
      // The alternative switch carries the day, so Continue is live.
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await fillDetails()
      await passLanguageStep()
      // The declarations step is shown, not billing-address.
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )
    })

    it('a 422 form_responses_required refetches the flow and routes to the missing form (landr-nj4z0)', async () => {
      const { pickDay, fillDetails } = declarationsSwitchSetup()
      // First fetch reports no flow (as if the client had lost it); the
      // refetch after the 422 returns the real one.
      mocks.getProductFlow
        .mockResolvedValueOnce({ steps: null })
        .mockResolvedValue(declarationsFlow())
      mocks.submitBooking.mockRejectedValue(
        new HttpError(
          422,
          'Unprocessable Entity',
          JSON.stringify({
            detail: {
              error: 'form_responses_required',
              form_keys: ['customer_declarations'],
            },
          }),
        ),
      )
      render(<App />)
      await pickProduct('Tandem flight')
      await pickDay()
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await fillDetails()
      await passLanguageStep()
      await passAddressStep()
      fireEvent.click(await screen.findByRole('button', { name: /confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )
    })

    // landr-wqd4w: review -> suggested product -> back. The answers given before
    // the detour must still be on the submit, whichever Back the guest uses.
    it.each([
      ['the widget back button', async () => {
        fireEvent.click(
          (await screen.findAllByRole('button', { name: /back to your booking/i }))[0]!,
        )
      }],
      ['browser Back', browserBack],
    ])('keeps the form answers after a look at a suggested product (%s)', async (_n, goBack) => {
      const { pickDay, fillDetails } = declarationsSwitchSetup()
      mocks.getOperatorSettings.mockResolvedValue({
        name: 'Op',
        cross_sell_hints_enabled: true,
      })
      mocks.getProductSuggestions.mockResolvedValue([
        { product_id: 'p-action', name: 'Action flight', source: 'product' },
      ])
      mocks.getProductFlow.mockImplementation(async (_t: string, id: string) =>
        id === 'p-tandem' ? declarationsFlow() : { steps: null },
      )
      mocks.submitBooking.mockRejectedValue(new Error('stop here'))
      render(<App />)
      await pickProduct('Tandem flight')
      await pickDay()
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await fillDetails()
      await passLanguageStep()
      fireEvent.click(await screen.findByTestId('cf-checkbox-license_valid-yes'))
      fireEvent.change(screen.getByTestId('cf-field-language'), { target: { value: 'en' } })
      fireEvent.click(screen.getByTestId('cf-submit'))
      await passAddressStep()
      fireEvent.click((await screen.findAllByTestId('cross-sell-hint-p-action'))[0]!)
      await waitFor(() =>
        expect(mocks.getProductFlow).toHaveBeenCalledWith(MOCK_TOKEN, 'p-action'),
      )
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: /confirm booking/i })).toBeNull(),
      )
      await goBack()
      fireEvent.click(await screen.findByRole('button', { name: /confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      expect(JSON.stringify(mocks.submitBooking.mock.calls[0])).toContain(
        '"form_key":"customer_declarations"',
      )
    })

    // Same detour with documents and a waiver: they come back too, and never
    // show up on the suggested product.
    it.each([
      ['the widget back button', async () => {
        fireEvent.click(
          (await screen.findAllByRole('button', { name: /back to your booking/i }))[0]!,
        )
      }],
      ['browser Back', browserBack],
    ])('keeps documents and waiver after a look at a suggested product (%s)', async (_n, goBack) => {
      const { pickDay, fillDetails } = declarationsSwitchSetup()
      const withDocs = (id: string, name: string) =>
        makeProduct({
          product_id: id,
          slug: id,
          service_time_shape: 'single_date',
          name,
          needs_pickup: false,
          hotel_offering: 'none',
          requires_verification: true,
          waiver_text_localized: { en: 'At my own risk.' },
        })
      mocks.listProducts.mockResolvedValue([
        withDocs('p-tandem', 'Tandem flight'),
        withDocs('p-action', 'Action flight'),
      ])
      mocks.getProductFlow.mockResolvedValue({ steps: null })
      mocks.getOperatorSettings.mockResolvedValue({
        name: 'Op',
        cross_sell_hints_enabled: true,
      })
      mocks.getProductSuggestions.mockResolvedValue([
        { product_id: 'p-action', name: 'Action flight', source: 'product' },
      ])
      const upload = (id: string, f: File) =>
        fireEvent.change(screen.getByTestId(id), { target: { files: [f] } })
      render(<App />)
      await pickProduct('Tandem flight')
      await pickDay()
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await screen.findByTestId('verification-fields')
      upload('verification-licence', new File(['x'], 'licence.jpg', { type: 'image/jpeg' }))
      upload('verification-insurance', new File(['x'], 'insurance.pdf', { type: 'application/pdf' }))
      fireEvent.change(screen.getByTestId('verification-signature'), {
        target: { value: 'Pat Example' },
      })
      fireEvent.click(screen.getByTestId('verification-accept'))
      await fillDetails()
      await passLanguageStep()
      await passAddressStep()
      expect(await screen.findByTestId('review-verification')).toHaveTextContent('licence.jpg')
      fireEvent.click((await screen.findAllByTestId('cross-sell-hint-p-action'))[0]!)
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: /confirm booking/i })).toBeNull(),
      )
      expect(document.body).not.toHaveTextContent('licence.jpg')
      await goBack()
      expect(await screen.findByTestId('review-verification')).toHaveTextContent('licence.jpg')
      expect(screen.getByTestId('review-verification')).toHaveTextContent('Signed by Pat Example')
      expect(screen.getByRole('button', { name: /confirm booking/i })).toBeEnabled()
    })

    // Shared setup for the switch edge cases below: a roomy Tandem (cap 8)
    // and a small Action (cap 2), both single_date, both offered to each other.
    function switchSetup(opts: { actionFlow?: unknown } = {}) {
      const day = new Date()
      day.setDate(day.getDate() + 1)
      const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
      mocks.getAvailability.mockImplementation(async (id: string) => [
        {
          availability_id: `${id}-0`,
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        } as AvailabilitySlot,
      ])
      const alt = (id: string, name: string) => ({
        product_id: id,
        slug: id,
        name,
        service_time_shape: 'single_date',
        price_from: '189.00',
        currency: 'EUR',
        available_dates: [iso],
      })
      mocks.getProductAlternatives.mockImplementation(async (id: string) =>
        id === 'p-tandem' ? [alt('p-action', 'Action flight')] : [alt('p-tandem', 'Tandem flight')],
      )
      const products = [
        makeProduct({
          product_id: 'p-tandem',
          slug: 'p-tandem',
          service_time_shape: 'single_date',
          max_party_size: 8,
          name: 'Tandem flight',
        }),
        makeProduct({
          product_id: 'p-action',
          slug: 'p-action',
          service_time_shape: 'single_date',
          max_party_size: 2,
          name: 'Action flight',
        }),
      ]
      mocks.listProducts.mockResolvedValue(products)
      mocks.getProductFlow.mockImplementation(async (_token: string, id: string) =>
        id === 'p-action' && opts.actionFlow ? opts.actionFlow : { steps: null },
      )
      const pickDay = async () => {
        const find = () =>
          Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-day]')).find(
            (b) => {
              const d = new Date(b.dataset.day ?? '')
              return (
                d.getFullYear() === day.getFullYear() &&
                d.getMonth() === day.getMonth() &&
                d.getDate() === day.getDate()
              )
            },
          )
        await waitFor(() => expect(find()).toBeDefined())
        fireEvent.click(find()!)
      }
      return { iso, pickDay }
    }

    it('switch clamps a carried party to the target cap and says so', async () => {
      const { pickDay } = switchSetup()
      render(<App />)
      await pickProduct('Tandem flight')
      await pickDay()
      for (let i = 0; i < 3; i++) {
        fireEvent.click(await screen.findByTestId('party-size-increase'))
      }
      expect(screen.getByTestId('party-size-value')).toHaveTextContent('4')

      fireEvent.click((await screen.findAllByTestId('alternative-row-p-action'))[0]!)
      const note = await screen.findByTestId('party-clamp-note')
      expect(note).toHaveTextContent(/Action flight takes up to 2 people/)
      expect(screen.getByTestId('party-size-value')).toHaveTextContent('2')
    })

    // The dates-step "How many of you?" stepper must reach the live estimate,
    // else the sidebar keeps pricing a party of 1 (scheduled add-on price bug).
    it('time-slot picker: party stepper feeds participants_count into the live estimate', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-05-15T08:00:00Z'))
      onTestFinished(() => {
        vi.useRealTimers()
      })
      const tomorrow = new Date(2026, 4, 16)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          daily_start_times: ['09:00', '11:00'],
          max_party_size: 4,
          name: 'City bike',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: null,
          date: '2026-05-16',
          start_time: '11:00:00',
          end_time: null,
          capacity: 4,
          capacity_reserved: 0,
          available_seats: 4,
          status: 'open',
        } as AvailabilitySlot,
      ])
      render(<App />)
      await pickProduct('City bike')
      await waitFor(
        () => {
          if (screen.queryAllByTestId('start-time-option').length === 0) {
            const btn = Array.from(
              document.querySelectorAll<HTMLButtonElement>('button[data-day]'),
            ).find((b) => {
              const d = new Date(b.dataset.day!)
              return d.getDate() === tomorrow.getDate() && d.getMonth() === tomorrow.getMonth()
            })
            expect(btn).toBeDefined()
            fireEvent.click(btn!)
          }
          expect(screen.getAllByTestId('start-time-option').length).toBeGreaterThan(0)
        },
        { timeout: 4000 },
      )
      fireEvent.click(screen.getByTestId('start-time-option'))
      fireEvent.click(await screen.findByTestId('party-size-increase'))
      expect(screen.getByTestId('party-size-value')).toHaveTextContent('2')
      await waitFor(
        () =>
          expect(mocks.estimateBookingPrice).toHaveBeenLastCalledWith(
            expect.anything(),
            expect.anything(),
            expect.objectContaining({ participants_count: 2 }),
          ),
        { timeout: 4000 },
      )
    })

    it('a switch whose fetch resolves after Continue was pressed is ignored', async () => {
      const { pickDay } = switchSetup()
      render(<App />)
      await pickProduct('Tandem flight')
      await pickDay()
      const row = (await screen.findAllByTestId('alternative-row-p-action'))[0]!
      let release: (v: Product[]) => void = () => {}
      const products = (await mocks.listProducts('t')) as Product[]
      mocks.listProducts.mockImplementationOnce(
        () => new Promise<Product[]>((resolve) => (release = resolve)),
      )
      fireEvent.click(row)
      fireEvent.click(await screen.findByTestId('single-date-picker-submit'))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      release(products)
      await new Promise((r) => setTimeout(r, 20))
      expect(screen.getByText(/your contact details/i)).toBeInTheDocument()
      expect(screen.queryByTestId('party-clamp-note')).not.toBeInTheDocument()
      expect(mocks.getAvailability).not.toHaveBeenCalledWith(
        'p-action',
        expect.anything(),
        expect.anything(),
        undefined,
      )
    })

    it('switching into a participants-first product keeps the day through the participants step', async () => {
      const { pickDay } = switchSetup({
        actionFlow: {
          steps: [
            { kind: 'participants', position: 1 },
            { kind: 'selection', position: 2 },
          ],
        },
      })
      render(<App />)
      await pickProduct('Tandem flight')
      await pickDay()
      fireEvent.click((await screen.findAllByTestId('alternative-row-p-action'))[0]!)

      // Participants come first, with no second Dates step in between.
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // Dates, with the carried day already chosen.
      await waitFor(() => expect(screen.getByTestId('single-date-selected')).toBeInTheDocument())
      expect(screen.getByTestId('single-date-picker-submit')).toBeEnabled()
    })

    // landr-mfgx4: the sidebar prices the picked date + time on the dates
    // step itself, not only after Continue.
    it('single_date + daily_start_times → sidebar prices the live pick before Continue', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-05-15T08:00:00Z'))
      onTestFinished(() => {
        vi.useRealTimers()
      })
      const tomorrow = new Date(2026, 4, 16)
      const iso = '2026-05-16'
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          daily_start_times: ['09:00', '11:00'],
          name: 'Tandem Timed',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: null,
          date: iso,
          start_time: '11:00:00',
          end_time: null,
          capacity: 2,
          capacity_reserved: 0,
          available_seats: 2,
          status: 'open',
        } as AvailabilitySlot,
      ])
      render(<App />)
      await pickProduct('Tandem Timed')
      const dayButton = () =>
        Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-day]')).find(
          (b) => {
            const d = new Date(b.dataset.day!)
            return d.getDate() === tomorrow.getDate() && d.getMonth() === tomorrow.getMonth()
          },
        )
      // The step transition can remount the picker right after a click, so
      // pick the day again until its times are on screen.
      await waitFor(
        () => {
          if (screen.queryAllByTestId('start-time-option').length === 0) {
            const btn = dayButton()
            expect(btn).toBeDefined()
            expect(btn).not.toBeDisabled()
            fireEvent.click(btn!)
          }
          expect(screen.getAllByTestId('start-time-option').length).toBeGreaterThan(0)
        },
        { timeout: 4000 },
      )
      fireEvent.click(screen.getByTestId('start-time-option'))
      await waitFor(
        () =>
          expect(mocks.estimateBookingPrice).toHaveBeenCalledWith(
            expect.anything(),
            expect.anything(),
            expect.objectContaining({ slot_start_time: '11:00' }),
          ),
        { timeout: 4000 },
      )
      expect(screen.getByTestId('availability-picker-submit')).toBeInTheDocument()
    })

    it('product_kind=digital_good → ShopComingSoonStub', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'digital_good',
          service_time_shape: null,
          name: 'PDF Guide',
        }),
      ])
      render(<App />)
      await pickProduct('PDF Guide')
      await waitFor(() => {
        expect(screen.getByTestId('shop-coming-soon-stub')).toBeInTheDocument()
        expect(screen.getByText(/Shop, which is coming soon/i)).toBeInTheDocument()
      })
    })

    it('product_kind=gift_card → ShopComingSoonStub', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'gift_card',
          service_time_shape: null,
          name: '50 EUR Gift Card',
        }),
      ])
      render(<App />)
      await pickProduct('50 EUR Gift Card')
      await waitFor(() => {
        expect(screen.getByTestId('shop-coming-soon-stub')).toBeInTheDocument()
      })
    })

    it('product_kind=physical_good → ShopComingSoonStub', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'physical_good',
          service_time_shape: null,
          name: 'Branded Wing',
        }),
      ])
      render(<App />)
      await pickProduct('Branded Wing')
      await waitFor(() => {
        expect(screen.getByTestId('shop-coming-soon-stub')).toBeInTheDocument()
      })
    })

    // landr-1kk.5: subscription is the one non-service kind that gets a
    // real checkout CTA instead of the stub — the deferred slice of
    // landr-c3t (ShopComingSoonStub's own comment used to list it under
    // "no code change needed there [for c3t]").
    it('product_kind=subscription → MembershipCheckoutStep, NOT ShopComingSoonStub', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'sub-1',
          product_kind: 'subscription',
          service_time_shape: null,
          name: 'On-Air Card',
        }),
      ])
      render(<App />)
      await pickProduct('On-Air Card')
      await waitFor(() => {
        expect(
          screen.getByTestId('membership-checkout-form'),
        ).toBeInTheDocument()
      })
      expect(
        screen.queryByTestId('shop-coming-soon-stub'),
      ).not.toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: /become a member/i }),
      ).toBeInTheDocument()
    })
  })

  describe('details step (landr-8c03, replacing landr-mbge participants count)', () => {
    async function pickProduct(name: string) {
      await waitFor(() => screen.getByText(name))
      // landr-d8rg.6: whole-card click target (role=button labelled by name).
      fireEvent.click(screen.getByRole('button', { name: new RegExp('^' + name) }))
      // landr-d8rg.4: card click now shows ProductDetailStep first.
      const bookBtn = await screen.findByTestId('product-detail-book-cta')
      fireEvent.click(bookBtn)
    }

    it('inserts a DetailsStep between pick-selection and fill-form for a service product with no hotel/pickup/addons', async () => {
      // single_date product, needs_pickup=false, hotel_offering='none'
      // → AFTER pick-selection the customer sees the details step,
      // NOT fill-form directly.
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Solo Lesson',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      // SingleDatePicker calls getAvailability — feed it one slot for today.
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])

      render(<App />)
      await pickProduct('Solo Lesson')

      // Land on SingleDatePicker.
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )

      // Pick the date cell + continue. The SingleDatePicker exposes a
      // button-grid via react-day-picker; clicking the date enables
      // Continue. We just click any enabled date cell, then Continue.
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      expect(dayButtons.length).toBeGreaterThan(0)
      fireEvent.click(dayButtons[0]!)

      const continueBtn = await screen.findByRole('button', {
        name: /continue/i,
      })
      fireEvent.click(continueBtn)

      // Now we should land on the DetailsStep — the booker contact
      // heading is the unambiguous marker.
      await waitFor(() =>
        expect(
          screen.getByText(/your contact details/i),
        ).toBeInTheDocument(),
      )

      // Fill in booker, click Continue → BookingForm (review screen).
      const bookerFirst = document.querySelector<HTMLInputElement>(
        'input[name="booker_first_name"]',
      )!
      const bookerLast = document.querySelector<HTMLInputElement>(
        'input[name="booker_last_name"]',
      )!
      const bookerEmail = document.querySelector<HTMLInputElement>(
        'input[name="booker_email"]',
      )!
      const bookerPhone = document.querySelector<HTMLInputElement>(
        'input[name="booker_phone"]',
      )!
      fireEvent.change(bookerFirst, { target: { value: 'Ada' } })
      fireEvent.change(bookerLast, { target: { value: 'Lovelace' } })
      fireEvent.change(bookerEmail, { target: { value: 'ada@example.com' } })
      fireEvent.change(bookerPhone, { target: { value: '+34 600000000' } })

      const detailsContinue = screen.getByRole('button', { name: /continue/i })
      fireEvent.click(detailsContinue)

      // landr-71kz.10: no remote flow configured (default mock) → no custom-form
      // step → straight to the review screen.
      await passLanguageStep()
      await passAddressStep()
    })

    // landr-b3g5: regression test — back-navigating from a downstream
    // step into the DetailsStep must restore the previously entered
    // booker + participants instead of wiping the form. The bug surfaced
    // because the App.tsx Back handlers reset the details step state to
    // { name: 'details', product, selection } — dropping booker and
    // participants — and DetailsStep had no way to recover them on
    // re-mount. The fix threads them through every Back transition and
    // hands them to DetailsStep as initialBooker / initialParticipants.
    it('restores booker + additional participants when back-navigating into DetailsStep', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      // landr-71kz.10: configure a custom form so there's an intermediate
      // pre-review step to back-navigate THROUGH (replacing the old hardcoded
      // declarations step). The core assertion is DetailsStep restoration.
      mocks.getProductFlow.mockResolvedValue(declarationsFlow())
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Solo Lesson',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])

      render(<App />)
      await pickProduct('Solo Lesson')

      // SingleDatePicker → pick a date → Continue.
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(
        await screen.findByRole('button', { name: /continue/i }),
      )

      // Land on DetailsStep — fill booker and add one extra participant.
      await waitFor(() =>
        expect(
          screen.getByText(/your contact details/i),
        ).toBeInTheDocument(),
      )
      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      fireEvent.click(
        screen.getByRole('button', { name: /add participant/i }),
      )
      setInput('participant_2_first_name', 'Grace')
      setInput('participant_2_last_name', 'Hopper')
      // landr-nkbi: participant phone is now required — supply it so Continue is enabled.
      setInput('participant_2_phone', '+34600000002')

      // Continue → CustomFormStep (landr-71kz.10: the configured custom form is
      // the pre-review intermediate step). Fill the required fields + continue.
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))
      await passLanguageStep()
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )
      fireEvent.click(screen.getByTestId('cf-checkbox-license_valid-yes'))
      fireEvent.change(screen.getByTestId('cf-field-language'), {
        target: { value: 'en' },
      })
      fireEvent.click(screen.getByTestId('cf-submit'))

      // Now on BookingForm (review screen).
      await passAddressStep()

      // Back from the review screen → the Address step → the custom-form step
      // (the last pre-review step shown on the way forward).
      fireEvent.click(screen.getByTestId('step-back-button'))
      await backPastAddressStep()
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )

      // Back on the custom form → the language step → DetailsStep.
      fireEvent.click(screen.getByTestId('step-back-button'))
      await backPastLanguageStep()

      // We should be back on DetailsStep with every field restored.
      await waitFor(() =>
        expect(
          screen.getByText(/your contact details/i),
        ).toBeInTheDocument(),
      )
      const value = (name: string) =>
        document.querySelector<HTMLInputElement>(`input[name="${name}"]`)
          ?.value
      expect(value('booker_first_name')).toBe('Ada')
      expect(value('booker_last_name')).toBe('Lovelace')
      expect(value('booker_email')).toBe('ada@example.com')
      expect(value('booker_phone')).toBe('+34 600000000')
      // Additional participant row restored with all required fields filled.
      expect(value('participant_2_first_name')).toBe('Grace')
      expect(value('participant_2_last_name')).toBe('Hopper')
      // landr-nkbi: phone round-trips through back-nav.
      expect(value('participant_2_phone')).toBe('+34600000002')
    })

    // landr-fn4i / landr-5krc (widget half of landr-5krc): end-to-end —
    // blurring the checkout email fires the OTP request, the optional code
    // field appears, and a typed code rides through App.tsx's top-level lift
    // (NOT the Step union — see BookingForm's memberPerkOtp doc) all the way
    // to the final submitBooking call as `member_perk_otp`. Also proves the
    // Back-then-forward round-trip: the code re-appears on DetailsStep
    // without re-firing the OTP request, and still reaches submit.
    it('threads the member-perk OTP code from DetailsStep through to the submit body, surviving a Back round-trip', async () => {
      // landr-y1t4: the code field only renders for an operator that actually
      // runs a membership programme, so this test has to be one. Without the
      // flag the field is (correctly) absent and there is no code to thread.
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        has_member_perks: true,
      })
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Solo Lesson',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'b-fn4i-e2e',
        semantic_state: 'pending',
      })

      render(<App />)
      await pickProduct('Solo Lesson')
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(
        await screen.findByRole('button', { name: /continue/i }),
      )
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )

      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      // The OTP request fires on the email's blur, not on every keystroke.
      fireEvent.blur(
        document.querySelector<HTMLInputElement>('input[name="booker_email"]')!,
      )
      await waitFor(() =>
        expect(mocks.requestSubscriptionPerkOtp).toHaveBeenCalledWith(
          MOCK_TOKEN,
          'ada@example.com',
        ),
      )
      const codeInput = await screen.findByTestId('member-perk-otp-input')
      fireEvent.change(codeInput, { target: { value: '123456' } })

      fireEvent.click(screen.getByRole('button', { name: /continue/i }))
      await passLanguageStep()
      await passAddressStep()

      // Back to DetailsStep: the code re-appears (top-level App state, not
      // wiped by the remount) and the OTP request is NOT fired again for an
      // unchanged email.
      fireEvent.click(screen.getByTestId('step-back-button'))
      await backPastAddressStep()
      await backPastLanguageStep()
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      const restoredCode = await screen.findByTestId('member-perk-otp-input')
      expect(restoredCode).toHaveValue('123456')
      expect(mocks.requestSubscriptionPerkOtp).toHaveBeenCalledTimes(1)

      // Forward again without retyping anything, then Confirm.
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))
      await passLanguageStep()
      await passAddressStep()
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() =>
        expect(mocks.submitBooking).toHaveBeenCalledTimes(1),
      )
      const body = mocks.submitBooking.mock.calls[0]![0]
      expect(body.member_perk_otp).toBe('123456')
    })

    // landr-n6ii3: the "Anything we should know?" comment is now editable on
    // every step from details onward, not just where it was first collected.
    // This walks details → assign-languages (a later step) → review, editing
    // the comment on the LATER step and never touching it again, to prove
    // the edit (a) shows up pre-filled from the draft and (b) is what
    // actually reaches the submit body — the single-source-of-truth
    // contract in BookingDraft.customerComment's doc.
    it('persists a comment edit made on a step AFTER details through to the submit body', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Solo Lesson',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'b-n6ii3-1',
        semantic_state: 'pending',
      })

      render(<App />)
      await pickProduct('Solo Lesson')
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(
        await screen.findByRole('button', { name: /continue/i }),
      )
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )

      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')

      // DetailsStep never gets a comment typed into it here — the whole
      // point is that the field is untouched on this step and only filled
      // in further down the funnel.
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // assign-languages: the field is pre-filled from the (empty) draft,
      // and this is where the customer actually types their comment.
      await screen.findByTestId('participant-language-board')
      // landr-80ubl.1: empty optional field sits behind "+ Add a note for us".
      fireEvent.click(screen.getByRole('button', { name: /add a note for us/i }))
      expect(screen.getByTestId('customer-comment')).toHaveValue('')
      fireEvent.change(screen.getByTestId('customer-comment'), {
        target: { value: 'Allergic to bee stings' },
      })
      await passLanguageStep()

      // review (fill-form): the edit made on assign-languages survived
      // without the customer ever re-typing it, and it's pre-filled here
      // too (editable, not just echoed read-only).
      await passAddressStep()
      expect(screen.getByTestId('customer-comment')).toHaveValue(
        'Allergic to bee stings',
      )

      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() =>
        expect(mocks.submitBooking).toHaveBeenCalledTimes(1),
      )
      const body = mocks.submitBooking.mock.calls[0]![0]
      expect(body.customer_comment).toBe('Allergic to bee stings')
    })
  })

  // landr-yf0n: same pattern as landr-b3g5 (DetailsStep) but for the
  // downstream steps. PickupLocationPicker is the easiest to exercise
  // at the App level — the only extra mock it needs is
  // listPickupLocationsForOperator (landr-lmudr.12; was listLocations),
  // already wired in the suite's beforeEach. The AccommodationStep path
  // requires getHotelsForOperator mocks which the per-step tests already cover; this
  // App-level test just guards the App.tsx wiring for pick-pickup.
  describe('back-nav state restoration (landr-yf0n)', () => {
    async function pickProduct(name: string) {
      await waitFor(() => screen.getByText(name))
      // landr-d8rg.6: whole-card click target (role=button labelled by name).
      fireEvent.click(screen.getByRole('button', { name: new RegExp('^' + name) }))
      // landr-d8rg.4: card click now shows ProductDetailStep first.
      const bookBtn = await screen.findByTestId('product-detail-book-cta')
      fireEvent.click(bookBtn)
    }

    it('restores the PickupLocationPicker radio choice when back-navigating from fill-form', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      // landr-71kz.10: a configured custom form sits between pickup and review,
      // so Back from review lands on the custom form (then Back → pickup).
      mocks.getProductFlow.mockResolvedValue(declarationsFlow())
      mocks.listProducts.mockResolvedValue([
        // needs_pickup=true + hotel_offering='none' → details → pickup
        // → custom-form → fill-form. The Back button must restore the
        // pickup choice.
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Tandem Flight',
          needs_pickup: true,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.listPickupLocationsForOperator.mockResolvedValue([
        {
          location_id: 'loc-a',
          name: 'Main Square',
          name_localized: null,
          parent_id: null,
          role_type: { code: 'pickup', label: 'Pickup' },
          place_roles: ['pickup'],
        },
        {
          location_id: 'loc-b',
          name: 'Beach Parking',
          name_localized: null,
          parent_id: null,
          role_type: { code: 'pickup', label: 'Pickup' },
          place_roles: ['pickup'],
        },
      ])

      render(<App />)
      await pickProduct('Tandem Flight')

      // SingleDatePicker → pick a date → Continue.
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(
        await screen.findByRole('button', { name: /continue/i }),
      )

      // DetailsStep → fill booker → Continue.
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // PickupLocationPicker → pick "Beach Parking" → Continue.
      await waitFor(() =>
        expect(screen.getByText('Beach Parking')).toBeInTheDocument(),
      )
      fireEvent.click(screen.getByRole('radio', { name: /Beach Parking/i }))
      fireEvent.click(screen.getByRole('button', { name: /Continue/i }))

      // landr-71kz.10: the configured custom form is the pre-review step.
      await passLanguageStep()
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )
      fireEvent.click(screen.getByTestId('cf-checkbox-license_valid-yes'))
      fireEvent.change(screen.getByTestId('cf-field-language'), {
        target: { value: 'de' },
      })
      fireEvent.click(screen.getByTestId('cf-submit'))

      // Land on fill-form (BookingForm review screen).
      await passAddressStep()

      // Click the top-left Back button — Review → Address, and once more back to
      // the custom-form step (the last pre-review step shown forward, not the
      // pickup picker).
      fireEvent.click(screen.getByTestId('step-back-button'))
      await backPastAddressStep()
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )

      // Click Back from the custom form — via the language step, back to
      // PickupLocationPicker.
      fireEvent.click(screen.getByTestId('step-back-button'))
      await backPastLanguageStep()

      // The picker re-mounts with Beach Parking still selected.
      await waitFor(() =>
        expect(screen.getByText('Beach Parking')).toBeInTheDocument(),
      )
      const beach = screen.getByRole('radio', { name: /Beach Parking/i })
      expect(beach).toBeChecked()
      // Continue stays enabled — the restored selection counts as a pick.
      expect(
        screen.getByRole('button', { name: /Continue/i }),
      ).not.toBeDisabled()
    })
  })

  // landr-87n9.1 + .2: hotel-booking flow. A needs_pickup product with a
  // hotel offering SKIPS the free-pickup step on the way forward (the hotel
  // is the pickup), so Back from the review/declarations screen must return
  // to the accommodation page, NOT the pickup picker. The same flow also
  // proves the live at-hotel total reaches the PriceSidebar while the
  // customer is picking rooms (before Continue).
  describe('hotel-booking back-nav + live at-hotel total (landr-87n9.1/.2)', () => {
    async function pickFirstProduct(name: string) {
      await waitFor(() => screen.getByText(name))
      // landr-d8rg.6: whole-card click target (role=button labelled by name).
      fireEvent.click(screen.getByRole('button', { name: new RegExp('^' + name) }))
      // landr-d8rg.4: card click now shows ProductDetailStep first.
      const bookBtn = await screen.findByTestId('product-detail-book-cta')
      fireEvent.click(bookBtn)
    }

    function setupHotelFlow() {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-1',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Guided Para Week',
          // needs_pickup=true would normally route to pick-pickup, but a
          // booked hotel makes the hotel the pickup → pick-pickup is SKIPPED.
          needs_pickup: true,
          hotel_offering: 'mandatory',
          price_per_unit: 90,
          currency: 'EUR',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.getHotelsForOperator.mockResolvedValue([
        {
          location_id: 'hotel-mirador',
          name: 'Hotel Mirador',
          name_localized: null,
          parent_id: null,
          role_type: { code: 'hotel', label: 'Hotel' },
        },
      ])
      mocks.getHotelRoomsForHotel.mockResolvedValue([
        {
          ...makeProduct({
            product_id: 'room-double',
            name: 'Double Room',
            product_kind: 'hotel_room',
            service_time_shape: null,
          }),
          price_per_unit: 80,
          currency: 'EUR',
          capacity_per_unit: 2,
        } as Product,
      ])
      // Estimate: when a hotel room line is present, return a hotel line
      // item + non-zero hotel_total so the "At-hotel total" pill renders.
      mocks.estimateBookingPrice.mockImplementation(
        async (_token: string, _productId: string, body: { addon_lines: { product_id: string; qty: number }[] }) => {
          const roomLine = body.addon_lines.find((l) => l.product_id === 'room-double')
          const hotelTotal = roomLine ? roomLine.qty * 80 : 0
          return {
            line_items: [
              {
                product_id: 'svc-1',
                label: 'Guided Para Week',
                qty: 1,
                units: 1,
                unit_price: '90.00',
                line_total: '90.00',
                paid_to: 'operator' as const,
              },
              ...(roomLine
                ? [
                    {
                      product_id: 'room-double',
                      label: 'Double Room',
                      qty: roomLine.qty,
                      units: 1,
                      unit_price: '80.00',
                      line_total: `${hotelTotal}.00`,
                      paid_to: 'hotel' as const,
                    },
                  ]
                : []),
            ],
            operator_total: '90.00',
            hotel_total: `${hotelTotal}.00`,
            grand_total: `${90 + hotelTotal}.00`,
            currency: 'EUR',
            applied_rules: [],
          }
        },
      )
    }

    async function advanceToAccommodation() {
      await pickFirstProduct('Guided Para Week')
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))

      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      // The hotel room is a capacity-2 Double Room; the occupancy gate now
      // requires both spots filled, so add a second guest before continuing.
      fireEvent.click(screen.getByRole('button', { name: /add participant/i }))
      setInput('participant_2_first_name', 'Grace')
      setInput('participant_2_last_name', 'Hopper')
      setInput('participant_2_phone', '+34600000002')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // AccommodationStep — auto-selects the lone hotel + lists rooms.
      await waitFor(() =>
        expect(screen.getByText('Double Room')).toBeInTheDocument(),
      )
    }

    it('shows the live at-hotel total in the sidebar as a room is picked (.2)', async () => {
      setupHotelFlow()
      render(<App />)
      await advanceToAccommodation()

      // Before picking a room: no hotel section in the sidebar.
      expect(
        screen.queryByTestId('price-sidebar-hotel-section'),
      ).not.toBeInTheDocument()

      // Pick one double room.
      fireEvent.click(
        screen.getByRole('button', { name: /Increase Double Room quantity/i }),
      )

      // The live at-hotel total pill appears with the room subtotal (€80).
      await waitFor(() =>
        expect(
          screen.getAllByTestId('price-sidebar-hotel-section').length,
        ).toBeGreaterThan(0),
      )
      const hotelTotals = screen.getAllByTestId('price-sidebar-hotel-total')
      expect(hotelTotals.some((el) => /80/.test(el.textContent ?? ''))).toBe(true)
    })

    it('Back from the custom form returns to the accommodation page, NOT the skipped pickup picker (.1)', async () => {
      // landr-71kz.10: a configured custom form is the pre-review step. The
      // hotel-is-pickup skip + back-to-accommodation contract is unchanged.
      mocks.getProductFlow.mockResolvedValue(declarationsFlow())
      setupHotelFlow()
      render(<App />)
      await advanceToAccommodation()

      // Pick a room + Continue.
      fireEvent.click(
        screen.getByRole('button', { name: /Increase Double Room quantity/i }),
      )
      // The room types' offers are evaluated before Continue turns ready.
      await waitFor(() => expect(screen.getByText('Ready to continue.')).toBeInTheDocument())
      fireEvent.click(screen.getByRole('button', { name: /Continue/i }))

      // The hotel is the pickup → pick-pickup is SKIPPED → custom form next.
      // We must NOT see the pickup picker.
      await passLanguageStep()
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )

      // Back from the custom form → the language step → accommodation page
      // (Double Room visible), NOT the pickup picker.
      fireEvent.click(screen.getByTestId('step-back-button'))
      await backPastLanguageStep()
      // landr-ykzuq: the REAL race, found by raising this wait's timeout and
      // reading the failure it was actually hiding. This hop re-mounts
      // AccommodationStep, which re-fetches hotels/rooms (landr-r6e5x.4's
      // "too tight on a cold, loaded run" — true, hence the explicit
      // timeout), AND the still-mounted PriceSidebar independently re-fetches
      // its own price estimate and renders a line item with the SAME room
      // name text (PriceSidebar.tsx's `li.label`). A bare
      // screen.getByText('Double Room') is unambiguous only in the WINDOW
      // before the sidebar's re-render lands — once both have settled (which
      // happens more often, not less, the longer this waits) there are two
      // matching elements and getByText throws "Found multiple elements",
      // which waitFor keeps retrying against a query that can never resolve
      // to exactly one match again, exhausting the timeout. Scoping into the
      // room card by its stable per-product testid (added alongside this
      // fix, see AccommodationStep.tsx) makes the query correct regardless
      // of how many other places on the page also say "Double Room".
      await waitFor(
        () =>
          expect(
            within(screen.getByTestId('room-card-room-double')).getByText(
              'Double Room',
            ),
          ).toBeInTheDocument(),
        { timeout: 5000 },
      )
      // Sanity: we did not land on a pickup picker.
      expect(screen.queryByText(/pickup/i)).not.toBeInTheDocument()
      // The room qty is restored (the stepper shows 1). Target the card title
      // specifically — the breadcrumb also renders an "Accommodation" crumb.
      expect(
        screen.getByText('Accommodation', {
          selector: '[data-slot="card-title"]',
        }),
      ).toBeInTheDocument()
    })
  })

  // landr-uwvl: the room-assignment / age / breakfast maps used to be keyed by
  // a bare party-member INDEX. DetailsStep.removeParticipant splices the
  // roster, so every member after the removed one slides down an index while
  // the map — carried untouched in the BookingDraft — stays put. The person now
  // at index k inherits the room of whoever used to be at index k, and the
  // booking SUBMITS that way (the landr-abme wrong-occupant class, by a
  // different mechanism).
  //
  // This is the full-funnel repro. It is RED on the pre-fix bundle: Alan ends
  // up in Grace's single room after Grace is removed.
  describe('room assignment survives a participant removal (landr-uwvl)', () => {
    const SINGLE_KEY = 'room-single::0'
    const DOUBLE_KEY = 'room-double::0'

    function setupRoomAssignmentFlow() {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      const iso = today.toISOString().slice(0, 10)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-1',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Guided Para Week',
          needs_pickup: false,
          hotel_offering: 'mandatory',
          price_per_unit: 90,
          currency: 'EUR',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.getHotelsForOperator.mockResolvedValue([
        {
          location_id: 'hotel-mirador',
          name: 'Hotel Mirador',
          name_localized: null,
          parent_id: null,
          role_type: { code: 'hotel', label: 'Hotel' },
        },
      ])
      // One capacity-1 single + one capacity-2 double = exactly 3 beds for the
      // 3-person party, so occupancy is complete and Continue is enabled.
      mocks.getHotelRoomsForHotel.mockResolvedValue([
        {
          ...makeProduct({
            product_id: 'room-single',
            name: 'Single Room',
            product_kind: 'hotel_room',
            service_time_shape: null,
          }),
          price_per_unit: 50,
          currency: 'EUR',
          capacity_per_unit: 1,
        } as Product,
        {
          ...makeProduct({
            product_id: 'room-double',
            name: 'Double Room',
            product_kind: 'hotel_room',
            service_time_shape: null,
          }),
          price_per_unit: 80,
          currency: 'EUR',
          capacity_per_unit: 2,
        } as Product,
      ])
    }

    const setInput = (name: string, value: string) =>
      fireEvent.change(
        document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
        { target: { value } },
      )

    const assignSelect = (memberIndex: number) =>
      screen.getByTestId(`assign-select-${memberIndex}`) as HTMLSelectElement

    const assignTo = (memberIndex: number, unitKey: string) =>
      fireEvent.change(assignSelect(memberIndex), { target: { value: unitKey } })

    async function advanceToRoomAssignment() {
      await waitFor(() => screen.getByText('Guided Para Week'))
      fireEvent.click(screen.getByRole('button', { name: /^Guided Para Week/ }))
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))

      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const days = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(days[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))

      // Details — booker Ada + Grace + Alan.
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34600000001')
      fireEvent.click(screen.getByTestId('add-participant'))
      setInput('participant_2_first_name', 'Grace')
      setInput('participant_2_last_name', 'Hopper')
      setInput('participant_2_phone', '+34600000002')
      fireEvent.click(screen.getByTestId('add-participant'))
      setInput('participant_3_first_name', 'Alan')
      setInput('participant_3_last_name', 'Turing')
      setInput('participant_3_phone', '+34600000003')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // Accommodation — take one of each room.
      await waitFor(() =>
        expect(screen.getByText('Double Room')).toBeInTheDocument(),
      )
      fireEvent.click(
        screen.getByRole('button', { name: /Increase Single Room quantity/i }),
      )
      fireEvent.click(
        screen.getByRole('button', { name: /Increase Double Room quantity/i }),
      )
      await waitFor(() =>
        expect(screen.getByTestId('room-assignment')).toBeInTheDocument(),
      )
    }

    it('removing a middle participant leaves everyone else in their own room', async () => {
      setupRoomAssignmentFlow()
      render(<App />)
      await advanceToRoomAssignment()

      // The customer's own arrangement, deliberately NOT the index-order
      // default: Grace alone in the single, Ada + Alan sharing the double.
      // (Unassign Ada first so the capacity-1 single is free for Grace.)
      assignTo(0, '')
      assignTo(1, SINGLE_KEY)
      assignTo(2, DOUBLE_KEY)
      assignTo(0, DOUBLE_KEY)
      await waitFor(() => expect(assignSelect(0).value).toBe(DOUBLE_KEY))
      expect(assignSelect(1).value).toBe(SINGLE_KEY)
      expect(assignSelect(2).value).toBe(DOUBLE_KEY)

      // Continue so the arrangement is COMMITTED into the booking draft (it
      // only lives in AccommodationStep state until then).
      // The room types' offers are evaluated before Continue turns ready.
      await waitFor(() => expect(screen.getByText('Ready to continue.')).toBeInTheDocument())
      fireEvent.click(screen.getByRole('button', { name: /Continue/i }))
      await passLanguageStep()
      await passAddressStep()

      // Breadcrumb back to the details form and remove Grace — the MIDDLE
      // participant. Alan slides from party index 2 to index 1.
      fireEvent.click(screen.getByTestId('breadcrumb-details'))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      expect(
        document.querySelector<HTMLInputElement>(
          'input[name="participant_2_first_name"]',
        )!.value,
      ).toBe('Grace')
      fireEvent.click(screen.getByTestId('remove-participant-2'))
      await waitFor(() =>
        expect(
          document.querySelector<HTMLInputElement>(
            'input[name="participant_2_first_name"]',
          )!.value,
        ).toBe('Alan'),
      )
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // Forward into the accommodation step again.
      await waitFor(() =>
        expect(screen.getByTestId('room-assignment')).toBeInTheDocument(),
      )
      await waitFor(() => expect(assignSelect(1)).toBeInTheDocument())

      // THE ASSERTION. Party is now [Ada, Alan].
      //   • Ada keeps the double she picked.
      //   • Alan keeps the double — he must NOT inherit Grace's single just
      //     because he now sits at the index Grace used to occupy.
      expect(assignSelect(0).value).toBe(DOUBLE_KEY)
      expect(assignSelect(1).value).toBe(DOUBLE_KEY)
      expect(assignSelect(1).value).not.toBe(SINGLE_KEY)
      // Sanity: index 1 really is Alan now, so the check above is about the
      // person and not about a stale label.
      expect(assignSelect(1).closest('label')!.textContent).toContain('Alan')
      // And nobody was silently invented into the vacated single.
      expect(screen.queryByTestId('assign-select-2')).not.toBeInTheDocument()
    })
  })

  // landr-7zc5.3: preview mode — banner + draft badge + absent-token live path.
  describe('preview mode (landr-7zc5.3)', () => {
    it('shows the preview-mode banner when ?preview_token= is in the URL', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&preview_token=prev-xyz`)
      mocks.listProducts.mockResolvedValue([
        makeProduct({ product_id: 'p-1', name: 'Published Product', is_publicly_listed: true }),
      ])
      render(<App />)
      await waitFor(() =>
        expect(screen.getByTestId('preview-mode-banner')).toBeInTheDocument(),
      )
      expect(screen.getByText(/Preview mode/i)).toBeInTheDocument()
    })

    it('does NOT show the preview-mode banner when no preview_token in the URL', async () => {
      // beforeEach sets /?w=MOCK_TOKEN (no preview_token).
      mocks.listProducts.mockResolvedValue([
        makeProduct({ product_id: 'p-1', name: 'Published Product', is_publicly_listed: true }),
      ])
      render(<App />)
      await settingsApplied()
      expect(screen.queryByTestId('preview-mode-banner')).not.toBeInTheDocument()
    })

    it('passes preview_token to listProducts when in preview mode', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&preview_token=prev-abc`)
      mocks.listProducts.mockResolvedValue([])
      render(<App />)
      await waitFor(() =>
        expect(mocks.listProducts).toHaveBeenCalledWith(
          MOCK_TOKEN,
          expect.objectContaining({ previewToken: 'prev-abc' }),
        ),
      )
    })

    it('does NOT pass preview_token to listProducts when absent from URL', async () => {
      // beforeEach sets /?w=MOCK_TOKEN — no preview_token.
      mocks.listProducts.mockResolvedValue([])
      render(<App />)
      await waitFor(() =>
        expect(mocks.listProducts).toHaveBeenCalledWith(
          MOCK_TOKEN,
          expect.not.objectContaining({ previewToken: expect.any(String) }),
        ),
      )
    })

    it('shows the "Draft — preview" badge on products with is_publicly_listed=false', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&preview_token=prev-xyz`)
      mocks.listProducts.mockResolvedValue([
        makeProduct({ product_id: 'p-pub', name: 'Live Product', is_publicly_listed: true }),
        makeProduct({ product_id: 'p-draft', name: 'Draft Product', is_publicly_listed: false }),
      ])
      render(<App />)
      await waitFor(() => expect(screen.getByText('Draft Product')).toBeInTheDocument())
      // Draft badge is on the draft product card.
      const badges = screen.getAllByTestId('draft-badge')
      expect(badges).toHaveLength(1)
      expect(badges[0]).toHaveTextContent(/Draft — preview/i)
      // No badge on the published product.
      expect(screen.getByText('Live Product')).toBeInTheDocument()
    })

    it('does NOT show any draft badge when is_publicly_listed is true or absent', async () => {
      // Normal live URL without preview_token.
      mocks.listProducts.mockResolvedValue([
        makeProduct({ product_id: 'p-1', name: 'Product A', is_publicly_listed: true }),
        makeProduct({ product_id: 'p-2', name: 'Product B' }), // no is_publicly_listed field
      ])
      render(<App />)
      await waitFor(() => expect(screen.getByText('Product A')).toBeInTheDocument())
      expect(screen.queryByTestId('draft-badge')).not.toBeInTheDocument()
    })
  })

  // landr-7jgo: hide sold-out products in the overview; deep-link a sold-out
  // product to a standalone "Fully booked" state; per-embed show_sold_out opt-in.
  describe('bookability / sold-out (landr-7jgo)', () => {
    it('hides non-bookable products from the catalogue overview by default', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({ product_id: 'p-ok', name: 'Bookable Tandem', bookable: true }),
        makeProduct({ product_id: 'p-out', name: 'Sold Out Trip', bookable: false }),
      ])
      render(<App />)
      await waitFor(() =>
        expect(screen.getByText('Bookable Tandem')).toBeInTheDocument(),
      )
      expect(screen.queryByText('Sold Out Trip')).not.toBeInTheDocument()
    })

    it('shows sold-out products as "Fully booked" when ?show_sold_out=true', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&show_sold_out=true`)
      mocks.listProducts.mockResolvedValue([
        makeProduct({ product_id: 'p-ok', name: 'Bookable Tandem', bookable: true }),
        makeProduct({ product_id: 'p-out', name: 'Sold Out Trip', bookable: false }),
      ])
      render(<App />)
      await waitFor(() =>
        expect(screen.getByText('Sold Out Trip')).toBeInTheDocument(),
      )
      expect(screen.getByTestId('fully-booked-badge')).toBeInTheDocument()
      // landr-d8rg.6: only the bookable product is a selectable card (role=button
      // labelled by its name); the sold-out one is a non-interactive
      // FullyBookedNotice.
      expect(
        screen.getByRole('button', { name: /^Bookable Tandem/ }),
      ).toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Sold Out Trip' }),
      ).not.toBeInTheDocument()
    })

    it('renders a sold-out single-product deep link as "Fully booked" (no picker / CTA)', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&product=sold-out-trip`)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'p-out',
          slug: 'sold-out-trip',
          name: 'Sold Out Trip',
          service_time_shape: 'fixed_window',
          bookable: false,
        }),
      ])
      render(<App />)
      await waitFor(() =>
        expect(screen.getByTestId('fully-booked-badge')).toBeInTheDocument(),
      )
      expect(screen.getByText('Sold Out Trip')).toBeInTheDocument()
      // No date picker spun up + no Select CTA.
      expect(screen.queryByText(/Pick a date/i)).not.toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Select' }),
      ).not.toBeInTheDocument()
      // A sold-out fixed_window deep link must not fetch windows/availability.
      expect(mocks.getFixedDateWindows).not.toHaveBeenCalled()
      expect(mocks.getAvailability).not.toHaveBeenCalled()
      // landr-3y1u3: same rule as the bookable deep link — no group/category
      // scope to return to, so no Back affordance on the sold-out state.
      expect(screen.queryByTestId('step-back-button')).not.toBeInTheDocument()
    })

    it('deep-links a BOOKABLE single product to product-detail first (landr-d8rg.4)', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&product=open-tandem`)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'p-ok',
          slug: 'open-tandem',
          name: 'Open Tandem',
          service_time_shape: 'single_date',
          bookable: true,
        }),
      ])
      render(<App />)
      // landr-d8rg.4: a ?product= deep link now lands on ProductDetailStep first.
      await waitFor(() =>
        expect(screen.getByTestId('product-detail-step')).toBeInTheDocument(),
      )
      expect(screen.getByText('Open Tandem')).toBeInTheDocument()
      expect(screen.queryByTestId('fully-booked-badge')).not.toBeInTheDocument()
      // Clicking Book enters the picker.
      fireEvent.click(screen.getByTestId('product-detail-book-cta'))
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
    })
  })

  // landr-d8rg.4: category entrance + product-detail routing.
  describe('category entrance + product-detail (landr-d8rg.4)', () => {
    function makeGroup(overrides: Partial<{
      id: string; slug: string; name: string; product_count: number
    }> = {}) {
      return {
        id: 'g-1',
        slug: 'tandemfluege',
        name: 'Tandemflüge',
        name_localized: null,
        description: null,
        description_localized: null,
        image_url: null,
        sort_order: 10,
        parent_id: null,
        product_count: 2,
        ...overrides,
      }
    }

    it('shows pick-category when operator has >1 non-empty group and no deep link', async () => {
      mocks.listProductGroups.mockResolvedValue([
        makeGroup({ id: 'g-1', slug: 'tandemfluege', name: 'Tandemflüge', product_count: 2 }),
        makeGroup({ id: 'g-2', slug: 'kurse', name: 'Kurse', product_count: 1 }),
      ])
      mocks.listProducts.mockResolvedValue([])
      render(<App />)
      await waitFor(() =>
        expect(screen.getByTestId('category-step')).toBeInTheDocument(),
      )
      expect(screen.getByText('Tandemflüge')).toBeInTheDocument()
      expect(screen.getByText('Kurse')).toBeInTheDocument()
    })

    it('skips pick-category and goes straight to pick-product for a single non-empty group operator', async () => {
      mocks.listProductGroups.mockResolvedValue([
        makeGroup({ id: 'g-1', slug: 'tandemfluege', name: 'Tandemflüge', product_count: 3 }),
      ])
      mocks.listProducts.mockResolvedValue([
        makeProduct({ name: 'Tandem Classic' }),
      ])
      render(<App />)
      await waitFor(() =>
        expect(screen.getByText('Tandem Classic')).toBeInTheDocument(),
      )
      expect(screen.queryByTestId('category-step')).not.toBeInTheDocument()
    })

    it('falls back to pick-product (unscoped) when the groups fetch errors', async () => {
      mocks.listProductGroups.mockRejectedValue(new Error('404 Not Found'))
      mocks.listProducts.mockResolvedValue([
        makeProduct({ name: 'Solo Flight' }),
      ])
      render(<App />)
      await waitFor(() =>
        expect(screen.getByText('Solo Flight')).toBeInTheDocument(),
      )
      expect(screen.queryByTestId('category-step')).not.toBeInTheDocument()
    })

    it('?group= deep link skips pick-category and shows pick-product scoped', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&group=tandemfluege`)
      // listProductGroups should NOT be called when ?group= is set
      mocks.listProducts.mockResolvedValue([
        makeProduct({ name: 'Tandem Classic', group_slug: 'tandemfluege' }),
      ])
      render(<App />)
      await waitFor(() =>
        expect(screen.getByText('Tandem Classic')).toBeInTheDocument(),
      )
      expect(mocks.listProductGroups).not.toHaveBeenCalled()
      expect(screen.queryByTestId('category-step')).not.toBeInTheDocument()
    })

    it('?product= deep link goes to product-detail (not directly to picker)', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&product=tandem-classic`)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          slug: 'tandem-classic',
          name: 'Tandem Classic',
          service_time_shape: 'single_date',
          bookable: true,
        }),
      ])
      render(<App />)
      await waitFor(() =>
        expect(screen.getByTestId('product-detail-step')).toBeInTheDocument(),
      )
      expect(await screen.findByText('Tandem Classic')).toBeInTheDocument()
      // listProductGroups should NOT be called for a ?product= deep link
      expect(mocks.listProductGroups).not.toHaveBeenCalled()
      // landr-3y1u3: a top-level ?product= deep link has no group/category
      // scope to return to (there's no catalogue the operator intended to
      // show), so the product-detail page renders no Back affordance.
      expect(screen.queryByTestId('step-back-button')).not.toBeInTheDocument()
    })

    // landr-frqgv.3 (epic landr-frqgv D1): a customer following the
    // "re-book" CTA from their own contact page (my.landr.de/c/{token})
    // lands on the SAME product-detail step as any other ?product= deep
    // link — unlike ?invite=, there's no product/date jump — but with
    // their own name/email/phone already filled in on DetailsStep.
    it('?c= prefills the booker fields on DetailsStep without skipping any step', async () => {
      window.history.replaceState(
        {},
        '',
        `/?w=${MOCK_TOKEN}&product=solo-lesson&c=cp-tok-1`,
      )
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          slug: 'solo-lesson',
          name: 'Solo Lesson',
          service_time_shape: 'single_date',
          bookable: true,
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.getContactPagePrefill.mockResolvedValue({
        first_name: 'Anna',
        last_name: 'Smith',
        email: 'anna@example.com',
        phone: '+34600111222',
        language: 'en',
      })

      render(<App />)
      await waitFor(() =>
        expect(screen.getByTestId('product-detail-step')).toBeInTheDocument(),
      )
      expect(mocks.getContactPagePrefill).toHaveBeenCalledWith('cp-tok-1')

      // Continue from product-detail → SingleDatePicker → pick a date →
      // Continue → DetailsStep. Same navigation as any plain product deep
      // link — nothing about ?c= changes the step sequence.
      fireEvent.click(
        await screen.findByTestId('product-detail-book-cta'),
      )
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      expect(dayButtons.length).toBeGreaterThan(0)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(
        await screen.findByRole('button', { name: /continue/i }),
      )

      await waitFor(() =>
        expect(
          screen.getByText(/your contact details/i),
        ).toBeInTheDocument(),
      )
      const value = (name: string) =>
        document.querySelector<HTMLInputElement>(`input[name="${name}"]`)
          ?.value
      await waitFor(() => expect(value('booker_first_name')).toBe('Anna'))
      expect(value('booker_last_name')).toBe('Smith')
      expect(value('booker_email')).toBe('anna@example.com')
      expect(value('booker_phone')).toBe('+34600111222')
    })

    it('?c= 404 is ignored silently — the plain wizard renders unprefilled', async () => {
      window.history.replaceState(
        {},
        '',
        `/?w=${MOCK_TOKEN}&product=solo-lesson&c=bad-token`,
      )
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          slug: 'solo-lesson',
          name: 'Solo Lesson',
          service_time_shape: 'single_date',
          bookable: true,
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.getContactPagePrefill.mockRejectedValue(
        new HttpError(404, 'Not Found', '{"detail":{"error":"not found"}}'),
      )

      render(<App />)
      await waitFor(() =>
        expect(screen.getByTestId('product-detail-step')).toBeInTheDocument(),
      )
      await waitFor(() =>
        expect(mocks.getContactPagePrefill).toHaveBeenCalledWith('bad-token'),
      )
      fireEvent.click(
        await screen.findByTestId('product-detail-book-cta'),
      )
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(
        await screen.findByRole('button', { name: /continue/i }),
      )
      await waitFor(() =>
        expect(
          screen.getByText(/your contact details/i),
        ).toBeInTheDocument(),
      )
      expect(
        document.querySelector<HTMLInputElement>(
          'input[name="booker_first_name"]',
        )?.value,
      ).toBe('')
    })

    // landr-frqgv.3 review fix: a restored (sessionStorage) mid-funnel
    // session must win over the ?c= prefill — otherwise an accidental
    // mobile pull-to-refresh with the contact-page link still in the URL
    // silently clobbers whatever booker fields the customer had already
    // edited back to the (possibly stale) contact-record values.
    it('?c= does not overwrite a restored session’s already-edited booker fields', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&c=cp-tok-1`)
      const product = makeProduct({
        product_id: 'p-1',
        slug: 'tandem',
        name: 'Tandem',
        service_time_shape: 'days_range',
      })
      mocks.listProducts.mockResolvedValue([product])
      // Simulate the sessionStorage snapshot a previous render persisted:
      // the customer was on DetailsStep with their OWN edited booker
      // fields already committed.
      window.sessionStorage.setItem(
        BOOKING_PROGRESS_STORAGE_KEY,
        JSON.stringify({ token: MOCK_TOKEN,
          step: {
            name: 'details',
            product,
            selection: { kind: 'days', selectedDays: ['2026-07-01'] },
            booker: {
              first_name: 'EditedName',
              last_name: 'EditedLast',
              email: 'edited@example.com',
              phone: '+34600999888',
            },
          },
          bookingDraft: {},
        }),
      )
      // A different value the API would otherwise prefill with — if this
      // wins, the fix failed.
      mocks.getContactPagePrefill.mockResolvedValue({
        first_name: 'Anna',
        last_name: 'Smith',
        email: 'anna@example.com',
        phone: '+34600111222',
        language: 'en',
      })

      render(<App />)
      await waitFor(() =>
        expect(
          document.querySelector<HTMLInputElement>(
            'input[name="booker_first_name"]',
          ),
        ).toBeInTheDocument(),
      )
      const value = (name: string) =>
        document.querySelector<HTMLInputElement>(`input[name="${name}"]`)
          ?.value
      expect(value('booker_first_name')).toBe('EditedName')
      expect(value('booker_last_name')).toBe('EditedLast')
      expect(value('booker_email')).toBe('edited@example.com')
      expect(value('booker_phone')).toBe('+34600999888')
      // The prefill effect must not even have fired — a restored session
      // skips it entirely, it doesn't just lose a race.
      expect(mocks.getContactPagePrefill).not.toHaveBeenCalled()
    })

    it('?invite= deep link resolves and lands directly on Dates, prefilled with the host’s days', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&invite=tok-1`)
      const product = makeProduct({
        product_id: 'p-invite',
        slug: 'guided-trip',
        name: 'Guided Trip',
        service_time_shape: 'days_range',
        hotel_offering: 'mandatory',
      })
      mocks.listProducts.mockResolvedValue([product])
      mocks.getAvailability.mockResolvedValue(
        ['2026-06-12', '2026-06-13', '2026-06-14'].map((date) => ({
          availability_id: `slot-${date}`,
          date,
          start_time: null,
          end_time: null,
          capacity: 5,
          capacity_reserved: 0,
          available_seats: 5,
          status: 'open',
        })),
      )
      mocks.getInvitePrefill.mockResolvedValue({
        operator_id: 'op-1',
        product_id: 'p-invite',
        dates: ['2026-06-12', '2026-06-13'],
        hotel_location_id: 'hotel-a',
        is_shared_double: true,
        invitee_first_name: 'Thomas',
        invitee_last_name: 'Klein',
        host_display_name: 'Olaf K***n',
        host_reference: 'A1B2C3D4',
        language: 'en',
      })
      render(<App />)
      await waitFor(() => {
        expect(mocks.getInvitePrefill).toHaveBeenCalledWith('tok-1')
      })
      // Skips category/product/product-detail entirely — lands on Dates,
      // shown first as a summary of the host's days (landr-l38a4).
      await waitFor(() => {
        expect(screen.getByTestId('invite-dates-summary')).toBeInTheDocument()
      })
      expect(screen.queryByTestId('product-detail-step')).not.toBeInTheDocument()
      const summary = screen.getByTestId('invite-dates-summary')
      expect(
        summary.querySelectorAll('[data-day="2026-06-12"], [data-day="2026-06-13"]'),
      ).toHaveLength(2)
      // Enabled once availability confirms every host day is still bookable.
      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: /Continue with these dates/i }),
        ).toBeEnabled()
      })
      // The persistent banner names the host and reference.
      expect(screen.getByTestId('invite-banner')).toHaveTextContent(
        'Olaf K***n',
      )
      expect(screen.getByTestId('invite-banner')).toHaveTextContent(
        'A1B2C3D4',
      )
      // The host's booking carries a hotel, so the banner names it (landr-2jsaf).
      expect(screen.getByTestId('invite-banner')).toHaveTextContent(
        'Dates and hotel are prefilled',
      )
      // "Change dates" opens the calendar on the host's first day's month —
      // not today's (landr-l38a4).
      fireEvent.click(screen.getByRole('button', { name: /Change dates/i }))
      await waitFor(() => {
        expect(screen.getByText(/Pick your dates/i)).toBeInTheDocument()
      })
      expect(screen.getByText(/June 2026/)).toBeInTheDocument()
      // Diff chrome renders against the host's 2-day baseline; the selection
      // starts pre-filled at those same 2 days (a no-op diff to start).
      expect(screen.getByTestId('multi-day-diff')).toBeInTheDocument()
      expect(screen.getByText(/2 days selected/i)).toBeInTheDocument()
    })

    // landr-5lrov: the shipped link is `/i/<token>` with NO `?w=`. Before this
    // ticket the widget read its operator from `?w=` alone, so every invite
    // link ever minted opened the landing page and dropped the invite — the
    // bug the customer actually hit. The operator now comes back WITH the
    // prefill and is adopted before any operator-scoped fetch.
    it('/i/<token> with no ?w= adopts the operator from the prefill and lands on Dates', async () => {
      window.history.replaceState({}, '', '/i/tok-short')
      const product = makeProduct({
        product_id: 'p-invite',
        slug: 'guided-trip',
        name: 'Guided Trip',
        service_time_shape: 'days_range',
        hotel_offering: 'mandatory',
      })
      mocks.listProducts.mockResolvedValue([product])
      mocks.getAvailability.mockResolvedValue(
        ['2026-06-12', '2026-06-13', '2026-06-14'].map((date) => ({
          availability_id: `slot-${date}`,
          date,
          start_time: null,
          end_time: null,
          capacity: 5,
          capacity_reserved: 0,
          available_seats: 5,
          status: 'open',
        })),
      )
      mocks.getInvitePrefill.mockResolvedValue({
        operator_id: 'op-1',
        widget_token: MOCK_TOKEN,
        product_id: 'p-invite',
        dates: ['2026-06-12', '2026-06-13'],
        hotel_location_id: 'hotel-a',
        is_shared_double: true,
        invitee_first_name: 'Thomas',
        invitee_last_name: 'Klein',
        host_display_name: 'Olaf K***n',
        host_reference: 'A1B2C3D4',
        language: 'en',
      })
      render(<App />)
      await waitFor(() => {
        expect(mocks.getInvitePrefill).toHaveBeenCalledWith('tok-short')
      })
      await waitFor(() => {
        expect(screen.getByTestId('invite-dates-summary')).toBeInTheDocument()
      })
      // The landing page — what this URL used to render — never appears.
      expect(
        screen.queryByText(/This is the booking-widget host for Landr/i),
      ).not.toBeInTheDocument()
      // Every operator-scoped fetch runs against the bootstrapped token.
      expect(mocks.listProducts).toHaveBeenCalledWith(MOCK_TOKEN)
      expect(mocks.getOperatorSettings).toHaveBeenCalledWith(MOCK_TOKEN)
      expect(screen.getByTestId('invite-banner')).toHaveTextContent('A1B2C3D4')
    })

    // landr-zeg4u.1: the bug this regression-tests — ensureProductFlow was a
    // useCallback([]) that closed over `token` at first render. On `/i/<token>`
    // (no `?w=`) that's null until the invite prefill resolves, so the
    // product's flow fetch ran with token=null, 404d, and the null result was
    // cached FOREVER in flowFetchesRef — degrading every invited booking to
    // the legacy plan (no custom_form step) even once the real token arrived,
    // and failing submit with the API's 422 form_responses_required. Assert
    // the custom-form step still renders (and its answers still ship as
    // form_responses) when the product is reached via an invite link.
    it('/i/<token> with a required custom_form still shows the declarations step before review (landr-zeg4u.1)', async () => {
      window.history.replaceState({}, '', '/i/tok-declarations')
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      const iso = today.toISOString().slice(0, 10)
      mocks.getProductFlow.mockResolvedValue(declarationsFlow())
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-invite-cf',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Tandem Flight',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.getInvitePrefill.mockResolvedValue({
        operator_id: 'op-1',
        widget_token: MOCK_TOKEN,
        product_id: 'svc-invite-cf',
        dates: [iso],
        hotel_location_id: null,
        is_shared_double: false,
        invitee_first_name: 'Thomas',
        invitee_last_name: 'Klein',
        host_display_name: 'Olaf K***n',
        host_reference: 'A1B2C3D4',
        language: 'en',
      })
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'bk-invite-1',
        status: 'confirmed',
      })

      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )

      render(<App />)
      await waitFor(() => {
        expect(mocks.getInvitePrefill).toHaveBeenCalledWith('tok-declarations')
      })
      // landr-2jsaf: this host booking has no hotel — the banner must not
      // claim one was prefilled.
      await waitFor(() => {
        expect(screen.getByTestId('invite-banner')).toHaveTextContent(
          'Dates are prefilled',
        )
      })
      expect(screen.getByTestId('invite-banner')).not.toHaveTextContent(/hotel/i)

      // Dates → pick a date → Continue.
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      await waitFor(() => {
        const enabled = screen
          .getAllByRole('gridcell')
          .map((c) => c.querySelector('button'))
          .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
        expect(enabled.length).toBeGreaterThan(0)
      })
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))

      // Your details → fill booker → Continue.
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      setInput('booker_first_name', 'Thomas')
      setInput('booker_last_name', 'Klein')
      setInput('booker_email', 'thomas@example.com')
      setInput('booker_phone', '+34 600000000')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // KEYSTONE ASSERTION: the invite flow still reaches the custom-form
      // step — NOT straight to review, which is the pre-fix bug.
      await passLanguageStep()
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )
      expect(screen.getByTestId('cf-field-language')).toBeInTheDocument()

      fireEvent.click(screen.getByTestId('cf-checkbox-license_valid-yes'))
      fireEvent.change(screen.getByTestId('cf-field-language'), {
        target: { value: 'en' },
      })
      fireEvent.click(screen.getByTestId('cf-submit'))

      await passAddressStep()
      fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }))

      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const submitBody = mocks.submitBooking.mock.calls[0]![0] as {
        form_responses?: {
          form_key: string
          answers: Record<string, unknown>
        }[]
      }
      expect(submitBody.form_responses).toBeDefined()
      const entry = submitBody.form_responses!.find(
        (r) => r.form_key === 'customer_declarations',
      )!
      expect(entry).toBeDefined()
      expect(entry.answers.license_valid).toEqual(['yes'])

      // getProductFlow was fetched with the BOOTSTRAPPED token, never null —
      // the direct regression check for the ensureProductFlow ref fix.
      expect(mocks.getProductFlow).toHaveBeenCalledWith(
        MOCK_TOKEN,
        'svc-invite-cf',
      )
      expect(mocks.getProductFlow).not.toHaveBeenCalledWith(
        null,
        expect.anything(),
      )

      // landr-wsttv: "Make another booking" starts a fresh booking — the
      // invite banner (and the invite itself) must not come back.
      fireEvent.click(
        await screen.findByRole('button', { name: /make another booking/i }),
      )
      await waitFor(() =>
        expect(screen.queryByText(/review your booking/i)).not.toBeInTheDocument(),
      )
      expect(screen.queryByTestId('invite-banner')).not.toBeInTheDocument()
    })

    // landr-qw2v8.2: the inviter booked this person WITHOUT a room ("arranges
    // own accommodation"). The invite must not force the shared room: the
    // invitee chooses guiding only or a room of their own.
    it('/i/<token> of an own-accommodation companion offers guiding-only or a room, never the shared room (landr-qw2v8.2)', async () => {
      window.history.replaceState({}, '', '/i/tok-own-acc')
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      const iso = today.toISOString().slice(0, 10)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-own-acc',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Tandem Flight',
          needs_pickup: false,
          hotel_offering: 'optional',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.getHotelsForOperator.mockResolvedValue([
        {
          location_id: 'hotel-a',
          name: 'Hotel Mirador',
          name_localized: null,
          parent_id: null,
          role_type: { code: 'hotel', label: 'Hotel' },
        },
      ])
      mocks.getInvitePrefill.mockResolvedValue({
        operator_id: 'op-1',
        widget_token: MOCK_TOKEN,
        product_id: 'svc-own-acc',
        dates: [iso],
        hotel_location_id: 'hotel-a',
        is_shared_double: false,
        own_accommodation: true,
        host_room_free_beds: null,
        host_room_name: null,
        host_room_capacity: null,
        invitee_first_name: 'Thomas',
        invitee_last_name: 'Klein',
        host_display_name: 'Olaf K***n',
        host_reference: 'A1B2C3D4',
        language: 'en',
      })
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'bk-own-1',
        status: 'confirmed',
      })
      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )

      render(<App />)
      await waitFor(() => {
        expect(screen.getByTestId('invite-banner')).toHaveTextContent(
          'No room is booked for you there',
        )
      })
      expect(screen.getByTestId('invite-banner')).not.toHaveTextContent(
        /hotel are prefilled/i,
      )

      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      await waitFor(() => {
        const enabled = screen
          .getAllByRole('gridcell')
          .map((c) => c.querySelector('button'))
          .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
        expect(enabled.length).toBeGreaterThan(0)
      })
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))

      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      setInput('booker_first_name', 'Thomas')
      setInput('booker_last_name', 'Klein')
      setInput('booker_email', 'thomas@example.com')
      setInput('booker_phone', '+34 600000000')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // Accommodation: guiding only (preselected) or a room - no shared room.
      await waitFor(() =>
        expect(
          screen.getByTestId('accommodation-mode-guiding-only'),
        ).toBeInTheDocument(),
      )
      expect(
        screen.getByTestId('accommodation-mode-guiding-only').querySelector('input')!,
      ).toBeChecked()
      expect(screen.getByTestId('accommodation-mode-package')).toHaveTextContent(
        'Book a room with us',
      )
      expect(
        screen.queryByTestId('accommodation-mode-shared-double'),
      ).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      await passLanguageStep()
      await passAddressStep()
      fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const body = mocks.submitBooking.mock.calls[0]![0] as {
        is_shared_double?: boolean
        invite_token?: string
        products: { product_id: string }[]
      }
      expect(body.invite_token).toBe('tok-own-acc')
      expect(body.is_shared_double).toBe(false)
      expect(body.products.map((p) => p.product_id)).toEqual(['svc-own-acc'])
    })

    it('/i/<token> whose prefill carries no widget_token falls back to the landing page', async () => {
      window.history.replaceState({}, '', '/i/tok-no-operator')
      mocks.listProducts.mockResolvedValue([])
      mocks.getInvitePrefill.mockResolvedValue({
        operator_id: 'op-1',
        widget_token: '',
        product_id: 'p-invite',
        dates: [],
        hotel_location_id: null,
        is_shared_double: true,
        invitee_first_name: 'Thomas',
        invitee_last_name: 'Klein',
        host_display_name: 'Olaf K***n',
        host_reference: 'A1B2C3D4',
        language: null,
      })
      render(<App />)
      await waitFor(() => {
        expect(
          screen.getByText(/This is the booking-widget host for Landr/i),
        ).toBeInTheDocument()
      })
      // No operator ⇒ nothing operator-scoped may be fetched.
      expect(mocks.listProducts).not.toHaveBeenCalled()
      expect(mocks.getOperatorSettings).not.toHaveBeenCalled()
    })

    it('/i/<token> that 404s falls back to the landing page, not a broken wizard', async () => {
      window.history.replaceState({}, '', '/i/bad-token')
      mocks.listProducts.mockResolvedValue([])
      mocks.getInvitePrefill.mockRejectedValue(
        new HttpError(404, 'Not Found', '{"detail":{"error":"not_found"}}'),
      )
      render(<App />)
      await waitFor(() => {
        expect(
          screen.getByText(/This is the booking-widget host for Landr/i),
        ).toBeInTheDocument()
      })
    })

    // An operator embedding the widget on their own page keeps their own
    // operator even if an invite token for someone else's is pasted in.
    it('?w= wins over the prefill widget_token when both are present', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&invite=tok-1`)
      mocks.listProducts.mockResolvedValue([])
      mocks.getInvitePrefill.mockResolvedValue({
        operator_id: 'op-other',
        widget_token: 'someone-elses-token',
        product_id: null,
        dates: [],
        hotel_location_id: null,
        is_shared_double: true,
        invitee_first_name: '',
        invitee_last_name: '',
        host_display_name: '',
        host_reference: '',
        language: null,
      })
      render(<App />)
      await waitFor(() => {
        expect(mocks.getInvitePrefill).toHaveBeenCalled()
      })
      await waitFor(() => {
        expect(mocks.getOperatorSettings).toHaveBeenCalledWith(MOCK_TOKEN)
      })
      expect(mocks.listProducts).not.toHaveBeenCalledWith('someone-elses-token')
    })

    it('?invite= 404 falls back to the plain wizard with a dismissible notice', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&invite=bad-token`)
      mocks.listProducts.mockResolvedValue([
        makeProduct({ name: 'Tandem Classic' }),
      ])
      mocks.getInvitePrefill.mockRejectedValue(
        new HttpError(404, 'Not Found', '{"detail":{"error":"not_found"}}'),
      )
      render(<App />)
      await waitFor(() => {
        expect(screen.getByTestId('invite-notice')).toBeInTheDocument()
      })
      expect(screen.getByTestId('invite-notice')).toHaveTextContent(
        "isn't valid any more",
      )
      // Plain wizard still renders normally.
      expect(await screen.findByText('Tandem Classic')).toBeInTheDocument()
      expect(screen.queryByTestId('invite-banner')).not.toBeInTheDocument()

      fireEvent.click(screen.getByTestId('invite-notice-dismiss'))
      expect(screen.queryByTestId('invite-notice')).not.toBeInTheDocument()
    })

    // landr-otml0.3 review fix (MINOR 7): the invited product can vanish
    // (deleted/deactivated/sold out) between the invite being minted and
    // opened — not a 404 from the invite endpoint itself, but the same
    // fallback applies.
    it('?invite= resolves but the invited product is gone/unbookable falls back to the plain wizard', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&invite=tok-1`)
      mocks.listProducts.mockResolvedValue([
        makeProduct({ name: 'Tandem Classic' }),
      ])
      mocks.getInvitePrefill.mockResolvedValue({
        operator_id: 'op-1',
        // References a product_id that never shows up in listProducts —
        // covers both "deleted" and "id typo" the same way.
        product_id: 'p-vanished',
        dates: ['2026-06-12'],
        hotel_location_id: null,
        is_shared_double: false,
        invitee_first_name: 'Thomas',
        invitee_last_name: 'Klein',
        host_display_name: 'Olaf K***n',
        host_reference: 'A1B2C3D4',
        language: 'en',
      })
      render(<App />)
      await waitFor(() => {
        expect(screen.getByTestId('invite-notice')).toBeInTheDocument()
      })
      expect(await screen.findByText('Tandem Classic')).toBeInTheDocument()
      expect(screen.queryByTestId('invite-banner')).not.toBeInTheDocument()
    })

    // landr-otml0.3 review fix (MINOR 5): product_id is nullable on the wire
    // (the host's product itself can be gone by the time the invite is
    // opened) — falls back the same way, without even attempting the
    // listProducts round-trip.
    it('?invite= resolves with a null product_id falls back to the plain wizard without a wasted invite-specific products fetch', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&invite=tok-1`)
      mocks.listProducts.mockResolvedValue([
        makeProduct({ name: 'Tandem Classic' }),
      ])
      mocks.getInvitePrefill.mockResolvedValue({
        operator_id: 'op-1',
        product_id: null,
        dates: [],
        hotel_location_id: null,
        is_shared_double: false,
        invitee_first_name: 'Thomas',
        invitee_last_name: 'Klein',
        host_display_name: 'Olaf K***n',
        host_reference: 'A1B2C3D4',
        language: null,
      })
      render(<App />)
      await waitFor(() => {
        expect(screen.getByTestId('invite-notice')).toBeInTheDocument()
      })
      expect(await screen.findByText('Tandem Classic')).toBeInTheDocument()
      // The plain wizard's own ProductList still fetches the catalogue as
      // usual — exactly once, not the invite effect's own extra lookup
      // (which a null product_id short-circuits before it would ever try
      // to match against the result).
      expect(mocks.listProducts).toHaveBeenCalledTimes(1)
      expect(mocks.listProducts).toHaveBeenCalledWith(
        MOCK_TOKEN,
        expect.objectContaining({ group: undefined, previewToken: undefined }),
      )
    })

    // landr-otml0.3 review fix (MINOR 4): before the invite resolves, the
    // widget must show a neutral loading state — never the product catalogue
    // — so there's no flash of "pick your own product" for a link that's
    // supposed to skip straight to Dates.
    it('?invite= shows a neutral resolving state, never the product catalogue, before it resolves', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&invite=tok-1`)
      mocks.listProducts.mockResolvedValue([
        makeProduct({ name: 'Tandem Classic' }),
      ])
      let resolveInvite!: (v: unknown) => void
      mocks.getInvitePrefill.mockReturnValue(
        new Promise((resolve) => {
          resolveInvite = resolve
        }),
      )
      render(<App />)
      await waitFor(() => {
        expect(screen.getByTestId('invite-resolving')).toBeInTheDocument()
      })
      expect(screen.queryByText('Tandem Classic')).not.toBeInTheDocument()
      resolveInvite({
        operator_id: 'op-1',
        product_id: null,
        dates: [],
        hotel_location_id: null,
        is_shared_double: false,
        invitee_first_name: 'Thomas',
        invitee_last_name: 'Klein',
        host_display_name: 'Olaf K***n',
        host_reference: 'A1B2C3D4',
        language: null,
      })
      await waitFor(() => {
        expect(screen.getByText('Tandem Classic')).toBeInTheDocument()
      })
    })

    it('selecting a group from pick-category scopes the product list to that group', async () => {
      mocks.listProductGroups.mockResolvedValue([
        makeGroup({ id: 'g-1', slug: 'tandemfluege', name: 'Tandemflüge', product_count: 2 }),
        makeGroup({ id: 'g-2', slug: 'kurse', name: 'Kurse', product_count: 1 }),
      ])
      mocks.listProducts.mockResolvedValue([
        makeProduct({ name: 'Tandem Classic' }),
      ])
      render(<App />)
      await waitFor(() =>
        expect(screen.getByTestId('category-step')).toBeInTheDocument(),
      )
      // Click "Tandemflüge" group button.
      fireEvent.click(screen.getByTestId('category-btn-tandemfluege'))
      // Should now show pick-product with scoped list.
      await waitFor(() =>
        expect(screen.getByText('Tandem Classic')).toBeInTheDocument(),
      )
      expect(screen.queryByTestId('category-step')).not.toBeInTheDocument()
      // listProducts called with the group slug.
      expect(mocks.listProducts).toHaveBeenCalledWith(
        MOCK_TOKEN,
        expect.objectContaining({ group: 'tandemfluege' }),
      )
    })

    it('card click → product-detail → Book → picker (end-to-end category flow)', async () => {
      mocks.listProductGroups.mockResolvedValue([
        makeGroup({ id: 'g-1', slug: 'tandemfluege', name: 'Tandemflüge', product_count: 2 }),
        makeGroup({ id: 'g-2', slug: 'kurse', name: 'Kurse', product_count: 1 }),
      ])
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          slug: 'tandem-classic',
          name: 'Tandem Classic',
          service_time_shape: 'time_slot',
          bookable: true,
        }),
      ])
      render(<App />)
      // Step 1: pick-category.
      await waitFor(() =>
        expect(screen.getByTestId('category-step')).toBeInTheDocument(),
      )
      fireEvent.click(screen.getByTestId('category-btn-tandemfluege'))
      // Step 2: pick-product (scoped list).
      await waitFor(() =>
        expect(screen.getByText('Tandem Classic')).toBeInTheDocument(),
      )
      // landr-d8rg.6: whole-card click target (role=button labelled by name).
      fireEvent.click(screen.getByRole('button', { name: /^Tandem Classic/ }))
      // Step 3: product-detail.
      await waitFor(() =>
        expect(screen.getByTestId('product-detail-step')).toBeInTheDocument(),
      )
      expect(await screen.findByText('Tandem Classic')).toBeInTheDocument()
      // Step 4: Book → picker (AvailabilityPicker for time_slot).
      fireEvent.click(screen.getByTestId('product-detail-book-cta'))
      await waitFor(() =>
        expect(mocks.getAvailability).toHaveBeenCalled(),
      )
      expect(screen.queryByTestId('product-detail-step')).not.toBeInTheDocument()
    })
  })

  // landr-jb1k.2: variant resolution precedence tests.
  // Precedence: explicit ?variant= URL param > operatorSettings.widget_variant > aurora.
  // The settings-driven default must NOT clobber a URL param NOR a switcher choice.
  describe('variant resolution precedence (landr-jb1k.2)', () => {
    function makeGroup(overrides: Partial<{ id: string; slug: string; name: string; product_count: number }> = {}) {
      return {
        id: 'g-1',
        slug: 'tandemfluege',
        name: 'Tandemflüge',
        name_localized: null,
        description: null,
        description_localized: null,
        image_url: null,
        sort_order: 10,
        parent_id: null,
        product_count: 2,
        ...overrides,
      }
    }

    async function renderWithCategoryStep() {
      mocks.listProductGroups.mockResolvedValue([
        makeGroup({ id: 'g-1', slug: 'tandem', name: 'Tandem', product_count: 2 }),
        makeGroup({ id: 'g-2', slug: 'courses', name: 'Courses', product_count: 1 }),
      ])
      mocks.listProducts.mockResolvedValue([])
      render(<App />)
      await waitFor(() =>
        expect(screen.getByTestId('category-step')).toBeInTheDocument(),
      )
      return screen.getByTestId('category-step')
    }

    it('uses aurora (default) when no URL param and operator has no widget_variant', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}`)
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        widget_variant: null,
      })
      const step = await renderWithCategoryStep()
      // After settings resolve, still aurora (no variant configured).
      await waitFor(() => {
        expect(step.dataset.variant).toBe('aurora')
      })
    })

    it('applies operatorSettings.widget_variant when no URL param is present', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}`)
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        widget_variant: 'summit',
      })
      const step = await renderWithCategoryStep()
      // After settings resolve, the step switches to the operator's variant.
      await waitFor(() => {
        expect(step.dataset.variant).toBe('summit')
      })
    })

    it('URL param beats operatorSettings.widget_variant', async () => {
      // Explicit ?variant=alpine in the URL — should win over operator's summit.
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&variant=alpine`)
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        widget_variant: 'summit',
      })
      const step = await renderWithCategoryStep()
      // Wait for settings to arrive — must stay alpine, NOT flip to summit.
      await waitFor(() => expect(mocks.getOperatorSettings).toHaveBeenCalled())
      // Give React one more tick to process the effect.
      await waitFor(() => {
        expect(step.dataset.variant).toBe('alpine')
      })
    })

    it('aurora fallback when widget_variant is null (no URL param)', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}`)
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        widget_variant: null,
      })
      const step = await renderWithCategoryStep()
      await waitFor(() => expect(mocks.getOperatorSettings).toHaveBeenCalled())
      await waitFor(() => {
        expect(step.dataset.variant).toBe('aurora')
      })
    })
  })

  // landr-4a5j: catalog layout resolution precedence tests.
  // Precedence: explicit ?catalog= URL param > operatorSettings.widget_catalog_layout
  // > 'categories' (current tile behaviour — pixel-identical default).
  describe('catalog layout resolution (landr-4a5j)', () => {
    function makeGroup(overrides: Partial<{ id: string; slug: string; name: string; product_count: number }> = {}) {
      return {
        id: 'g-1',
        slug: 'guiding',
        name: 'Guiding',
        name_localized: null,
        description: null,
        description_localized: null,
        image_url: null,
        sort_order: 10,
        parent_id: null,
        product_count: 2,
        ...overrides,
      }
    }

    function twoGroups() {
      mocks.listProductGroups.mockResolvedValue([
        makeGroup({ id: 'g-1', slug: 'guiding', name: 'Guiding', product_count: 1 }),
        makeGroup({ id: 'g-2', slug: 'travels', name: 'Travels', product_count: 1 }),
      ])
    }

    it('defaults to the category tiles when no URL param and no operator setting', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}`)
      twoGroups()
      mocks.listProducts.mockResolvedValue([])
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        widget_catalog_layout: null,
      })
      render(<App />)
      await waitFor(() =>
        expect(screen.getByTestId('category-step')).toBeInTheDocument(),
      )
      expect(screen.queryByTestId('expanded-catalog')).not.toBeInTheDocument()
    })

    it('?catalog=expanded skips tiles and renders the expanded catalog', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&catalog=expanded`)
      twoGroups()
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'a', slug: 'guided-day', name: 'Guided paragliding day',
          group_slug: 'guiding', bookable: true,
        }),
      ])
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        widget_catalog_layout: null,
      })
      render(<App />)
      await waitFor(() =>
        expect(screen.getByText('Guided paragliding day')).toBeInTheDocument(),
      )
      expect(screen.queryByTestId('category-step')).not.toBeInTheDocument()
      // Unscoped fetch — no per-group `group` filter (no N+1).
      expect(mocks.listProducts).toHaveBeenCalledWith(
        MOCK_TOKEN,
        expect.not.objectContaining({ group: expect.anything() }),
      )
    })

    it('applies operatorSettings.widget_catalog_layout=expanded when no URL param', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}`)
      twoGroups()
      mocks.listProducts.mockResolvedValue([])
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        widget_catalog_layout: 'expanded',
      })
      render(<App />)
      await waitFor(() =>
        expect(screen.getByTestId('expanded-catalog')).toBeInTheDocument(),
      )
      expect(screen.queryByTestId('category-step')).not.toBeInTheDocument()
    })

    it('?catalog=categories overrides operatorSettings.widget_catalog_layout=expanded', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&catalog=categories`)
      twoGroups()
      mocks.listProducts.mockResolvedValue([])
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        widget_catalog_layout: 'expanded',
      })
      render(<App />)
      await waitFor(() =>
        expect(screen.getByTestId('category-step')).toBeInTheDocument(),
      )
      // Give the settings-driven effect a beat — must NOT clobber the URL param.
      await settingsApplied()
      expect(screen.queryByTestId('expanded-catalog')).not.toBeInTheDocument()
    })

    it('?group= deep link is unaffected by ?catalog=expanded', async () => {
      window.history.replaceState(
        {}, '', `/?w=${MOCK_TOKEN}&group=guiding&catalog=expanded`,
      )
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'a', slug: 'guided-day', name: 'Guided paragliding day',
          group_slug: 'guiding',
        }),
      ])
      render(<App />)
      await waitFor(() =>
        expect(screen.getByText('Guided paragliding day')).toBeInTheDocument(),
      )
      expect(mocks.listProductGroups).not.toHaveBeenCalled()
      expect(screen.queryByTestId('expanded-catalog')).not.toBeInTheDocument()
      expect(screen.queryByTestId('category-step')).not.toBeInTheDocument()
    })

    it('?product= deep link is unaffected by ?catalog=expanded', async () => {
      window.history.replaceState(
        {}, '', `/?w=${MOCK_TOKEN}&product=tandem-classic&catalog=expanded`,
      )
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          slug: 'tandem-classic', name: 'Tandem Classic',
          service_time_shape: 'single_date', bookable: true,
        }),
      ])
      render(<App />)
      await waitFor(() =>
        expect(screen.getByTestId('product-detail-step')).toBeInTheDocument(),
      )
      expect(mocks.listProductGroups).not.toHaveBeenCalled()
      expect(screen.queryByTestId('expanded-catalog')).not.toBeInTheDocument()
    })
  })

  // landr (breadcrumb): the back affordance becomes a full clickable trail, and
  // jumping back to an earlier step restores its previously-entered state.
  // landr-6eita.1: `?product=<slug>&start=dates` — a single-product embed
  // whose host page already describes the product opens straight on the date
  // picker. The product-detail step is skipped and nothing leads back to it.
  describe('start=dates single-product embed (landr-6eita.1)', () => {
    // The multi-step walk below is the slowest thing in this block; under a
    // loaded full-suite run the default 1s waitFor budget occasionally ran out.
    const SLOW_FLOW = { timeout: 5000 }

    function mockOpenDay() {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      const iso = today.toISOString().slice(0, 10)
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      return iso
    }

    function mockGuidedDay(overrides: Partial<Product> = {}) {
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'p-gd',
          slug: 'guided-day',
          name: 'Guided Day',
          product_kind: 'service',
          service_time_shape: 'single_date',
          needs_pickup: false,
          hotel_offering: 'none',
          bookable: true,
          ...overrides,
        }),
      ])
    }

    it('opens on the date picker with no product-detail step and no Back', async () => {
      window.history.replaceState(
        {}, '', `/?w=${MOCK_TOKEN}&product=guided-day&start=dates`,
      )
      mockGuidedDay()
      render(<App />)
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      expect(screen.queryByTestId('product-detail-step')).not.toBeInTheDocument()
      expect(screen.queryByTestId('step-back-button')).not.toBeInTheDocument()
      expect(screen.queryByTestId('step-breadcrumb')).not.toBeInTheDocument()
    })

    it('starts the breadcrumb at Dates — no product crumb to jump back to', async () => {
      window.history.replaceState(
        {}, '', `/?w=${MOCK_TOKEN}&product=guided-day&start=dates`,
      )
      mockGuidedDay()
      const iso = mockOpenDay()
      render(<App />)
      // The availability fetch settles after the picker mounts and the
      // calendar re-renders around it, so a click can land on a day button
      // that is replaced a moment later — retry until the pick sticks.
      await waitFor(() => {
        const openDay = screen
          .getAllByRole('gridcell')
          .map((cell) => cell.querySelector('button'))
          .find((b): b is HTMLButtonElement => !!b && !b.disabled)
        expect(openDay).toBeDefined()
        fireEvent.click(openDay!)
        expect(screen.getByTestId('single-date-selected')).toHaveAttribute('data-date', iso)
      }, SLOW_FLOW)
      fireEvent.click(
        await screen.findByRole('button', { name: /continue/i }, SLOW_FLOW),
      )

      await waitFor(
        () => expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
        SLOW_FLOW,
      )
      const breadcrumb = screen.getByTestId('step-breadcrumb')
      const crumbs = Array.from(breadcrumb.querySelectorAll('li')).map(
        (li) => li.textContent,
      )
      expect(crumbs).toEqual(['Dates', 'Participants'])
      expect(breadcrumb).not.toHaveTextContent('Guided Day')

      // Back from details lands on Dates, which again offers no Back.
      fireEvent.click(screen.getByTestId('step-back-button'))
      await waitFor(
        () => expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
        SLOW_FLOW,
      )
      expect(screen.getByTestId('single-date-selected')).toHaveAttribute('data-date', iso)
      expect(screen.queryByTestId('step-back-button')).not.toBeInTheDocument()
      expect(screen.queryByTestId('product-detail-step')).not.toBeInTheDocument()
    })

    it('a sold-out product still shows "Fully booked"', async () => {
      window.history.replaceState(
        {}, '', `/?w=${MOCK_TOKEN}&product=guided-day&start=dates`,
      )
      mockGuidedDay({ bookable: false })
      render(<App />)
      await waitFor(() =>
        expect(screen.getByTestId('fully-booked-badge')).toBeInTheDocument(),
      )
      expect(screen.queryByText(/Pick a date/i)).not.toBeInTheDocument()
    })

    it('is ignored without ?product= (catalogue → product-detail as usual)', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&start=dates`)
      mockGuidedDay()
      render(<App />)
      await waitFor(() => screen.getByText('Guided Day'))
      fireEvent.click(screen.getByRole('button', { name: /^Guided Day/ }))
      await waitFor(() =>
        expect(screen.getByTestId('product-detail-step')).toBeInTheDocument(),
      )
    })

    it('a product picked from the fallback catalogue (unresolved slug) keeps product-detail', async () => {
      window.history.replaceState(
        {}, '', `/?w=${MOCK_TOKEN}&product=no-such-slug&start=dates`,
      )
      mockGuidedDay()
      render(<App />)
      await waitFor(() => screen.getByText('Guided Day'))
      fireEvent.click(screen.getByRole('button', { name: /^Guided Day/ }))
      await waitFor(() =>
        expect(screen.getByTestId('product-detail-step')).toBeInTheDocument(),
      )
      fireEvent.click(screen.getByTestId('product-detail-book-cta'))
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      // The normal date step keeps its Back affordance.
      expect(screen.getByTestId('step-back-button')).toBeInTheDocument()
    })
  })

  describe('breadcrumb navigation + date restore (landr)', () => {
    async function pickProduct(name: string) {
      await waitFor(() => screen.getByText(name))
      fireEvent.click(screen.getByRole('button', { name: new RegExp('^' + name) }))
      const bookBtn = await screen.findByTestId('product-detail-book-cta')
      fireEvent.click(bookBtn)
    }

    it('shows a breadcrumb on funnel steps and restores the prior date when jumping back to Dates', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      const iso = today.toISOString().slice(0, 10)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Tandem Flight',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])

      render(<App />)
      await pickProduct('Tandem Flight')

      // SingleDatePicker → pick the (only) available day → Continue.
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      expect(screen.getByTestId('single-date-selected')).toHaveAttribute('data-date', iso)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))

      // DetailsStep → the breadcrumb is now visible with both prior steps.
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      const breadcrumb = screen.getByTestId('step-breadcrumb')
      expect(breadcrumb).toHaveTextContent('Dates')
      expect(breadcrumb).toHaveTextContent('Participants')

      // Jump back to the Dates step via the breadcrumb (its penultimate crumb
      // carries the canonical step-back-button hook).
      fireEvent.click(screen.getByTestId('step-back-button'))

      // Back on the date picker, with the previously chosen date restored so it
      // can be edited rather than re-picked from scratch.
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      expect(screen.getByTestId('single-date-selected')).toHaveAttribute('data-date', iso)
      expect(
        screen.getByRole('button', { name: /continue/i }),
      ).not.toBeDisabled()
    })

    // landr-nmed: REGRESSION — Martin-demo-critical data-loss bug. Jumping BACK
    // to an early step (Dates) via the breadcrumb FROM A DEEPER STEP (review),
    // changing the selection, and continuing forward must PRESERVE all already-
    // entered downstream data (booker + participants + companions) — it must NOT
    // wipe the form back to empty. It must also let the upstream change (the new
    // date) take effect, i.e. no stale state. Before the fix, afterSelection
    // rebuilt the details step from scratch (no booker/participants), so the
    // customer re-typed everything after editing one date.
    it('preserves booker + participants (and applies the new date) when jumping back to Dates via the breadcrumb and continuing forward', async () => {
      // Non-para42 operator → no declarations step, so the funnel is
      // Dates → Your details → Review (the minimal repro for the wipe).
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'test-operator',
        expose_seats_to_customer: false,
      })
      const day1 = new Date()
      day1.setHours(12, 0, 0, 0)
      const day2 = new Date(day1)
      day2.setDate(day2.getDate() + 1)
      const iso1 = day1.toISOString().slice(0, 10)
      const iso2 = day2.toISOString().slice(0, 10)

      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-1',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Tandem Flight',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso1,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
        {
          availability_id: 'a-2',
          date: iso2,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'bk-1',
        status: 'confirmed',
      })

      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      const value = (name: string) =>
        document.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value

      render(<App />)
      await pickProduct('Tandem Flight')

      // Dates → pick day 1 → Continue.
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      // The single_date picker exposes the selected ISO via a testid. Today
      // (= day1) is the first enabled cell; click it, then assert iso1.
      const enabledDay1 = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(enabledDay1[0]!)
      expect(screen.getByTestId('single-date-selected')).toHaveAttribute('data-date', iso1)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))

      // Your details → fill booker + add one participant → Continue.
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      fireEvent.click(screen.getByRole('button', { name: /add participant/i }))
      setInput('participant_2_first_name', 'Grace')
      setInput('participant_2_last_name', 'Hopper')
      setInput('participant_2_phone', '+34600000002')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // Review (fill-form) — no declarations for test-operator.
      await passLanguageStep()
      await passAddressStep()
      // The breadcrumb now shows Dates as a NON-penultimate crumb, so it has
      // its own testid (the bug only manifests on a true breadcrumb JUMP).
      const datesCrumb = screen.getByTestId('breadcrumb-pick-selection')
      fireEvent.click(datesCrumb)

      // Back on the date picker with day 1 restored. Change to day 2.
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      expect(screen.getByTestId('single-date-selected')).toHaveAttribute('data-date', iso1)
      const allDays = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      // Click the OTHER enabled day (day 2).
      fireEvent.click(allDays[allDays.length - 1]!)
      expect(screen.getByTestId('single-date-selected')).toHaveAttribute('data-date', iso2)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))

      // CRITICAL ASSERTION 1: the DetailsStep re-mounts with the booker AND the
      // additional participant still populated — NOT wiped.
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      expect(value('booker_first_name')).toBe('Ada')
      expect(value('booker_last_name')).toBe('Lovelace')
      expect(value('booker_email')).toBe('ada@example.com')
      expect(value('booker_phone')).toBe('+34 600000000')
      expect(value('participant_2_first_name')).toBe('Grace')
      expect(value('participant_2_last_name')).toBe('Hopper')
      expect(value('participant_2_phone')).toBe('+34600000002')

      // Continue forward to review and submit.
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))
      await passLanguageStep()
      await passAddressStep()
      fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }))

      // CRITICAL ASSERTION 2: the final submit payload carries the preserved
      // booker + both participants AND the NEW date (no stale state).
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const submitBody = mocks.submitBooking.mock.calls[0]![0] as {
        customer_first_name: string
        participants: { first_name: string }[]
        products: { product_id: string; selected_days: string[] }[]
      }
      expect(submitBody.customer_first_name).toBe('Ada')
      // participants[0] mirrors the booker; participants[1] is Grace.
      expect(submitBody.participants.map((p) => p.first_name)).toEqual([
        'Ada',
        'Grace',
      ])
      // The upstream date change took effect — the service line books day 2.
      const serviceLine = submitBody.products.find(
        (l) => l.product_id === 'svc-1',
      )!
      expect(serviceLine.selected_days).toEqual([iso2])
    })
  })

  // landr-rmcsu.5: the dates step asks "How many of you?", marks days that
  // cannot take the group, pre-creates that many participant rows, and the
  // review step's "Change dates" re-opens the calendar on the committed days
  // (it used to drop them) with the group size kept.
  describe('group size on the dates step (landr-rmcsu.5)', () => {
    it('stepper marks short days, pre-fills participants, and Change dates keeps the selection', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'test-operator',
        expose_seats_to_customer: false,
      })
      const day1 = new Date()
      day1.setHours(12, 0, 0, 0)
      const day2 = new Date(day1)
      day2.setDate(day2.getDate() + 1)
      const iso = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-grp',
          product_kind: 'service',
          service_time_shape: 'days_range',
          is_contiguous: false,
          name: 'Group Day',
          needs_pickup: false,
          hotel_offering: 'none',
          max_party_size: 8,
        }),
      ])
      const slotFor = (d: Date, seats: number) => ({
        availability_id: `a-${iso(d)}`,
        date: iso(d),
        start_time: null,
        end_time: null,
        capacity: 10,
        capacity_reserved: 10 - seats,
        available_seats: seats,
        status: 'open',
      })
      mocks.getAvailability.mockResolvedValue([slotFor(day1, 10), slotFor(day2, 1)])
      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )

      render(<App />)
      await waitFor(() => screen.getByText('Group Day'))
      fireEvent.click(screen.getByRole('button', { name: /^Group Day/ }))
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))

      await waitFor(() => expect(screen.getByText(/Pick your dates/i)).toBeInTheDocument())
      expect(screen.getByTestId('party-size-value')).toHaveTextContent('1')
      await waitFor(() =>
        expect(document.querySelector('button[data-short="true"]')).toBeNull(),
      )
      fireEvent.click(screen.getByRole('button', { name: 'One person more' }))
      expect(screen.getByTestId('party-size-value')).toHaveTextContent('2')
      // day2 has 1 seat → short for 2: marked and not selectable.
      const shortBtn = document.querySelector<HTMLButtonElement>('button[data-short="true"]')
      expect(shortBtn).not.toBeNull()
      expect(shortBtn).toBeDisabled()

      const enabled = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(enabled[0]!)
      expect(screen.getByText('1 day selected')).toBeInTheDocument()
      fireEvent.click(screen.getByTestId('multi-day-step-submit'))

      // Details: the second participant row already exists.
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      expect(screen.getByTestId('participant-row-2')).toBeInTheDocument()
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      setInput('participant_2_first_name', 'Grace')
      setInput('participant_2_last_name', 'Hopper')
      setInput('participant_2_phone', '+34600000002')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      await passLanguageStep()
      await passAddressStep()
      // Seats ran out meanwhile → the review offers "Change dates".
      mocks.submitBooking.mockRejectedValueOnce(
        new HttpError(
          422,
          'Unprocessable Entity',
          JSON.stringify({ detail: { error: 'capacity_exceeded', message: 'full' } }),
        ),
      )
      fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }))
      fireEvent.click(await screen.findByTestId('review-change-dates'))

      // Back on the calendar with the committed day still selected and the
      // group size kept.
      await waitFor(() => expect(screen.getByText(/Pick your dates/i)).toBeInTheDocument())
      expect(screen.getByText('1 day selected')).toBeInTheDocument()
      expect(screen.getByTestId('party-size-value')).toHaveTextContent('2')
      await waitFor(() =>
        expect(screen.getByTestId('multi-day-step-submit')).not.toBeDisabled(),
      )
    })

    // landr-rmcsu.7: the group size belongs to the product it was chosen for.
    it('switching to a different product resets the group size', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'test-operator',
        expose_seats_to_customer: false,
      })
      const day1 = new Date()
      day1.setHours(12, 0, 0, 0)
      const iso = `${day1.getFullYear()}-${String(day1.getMonth() + 1).padStart(2, '0')}-${String(day1.getDate()).padStart(2, '0')}`
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-a',
          product_kind: 'service',
          service_time_shape: 'days_range',
          is_contiguous: false,
          name: 'Group Day A',
          needs_pickup: false,
          hotel_offering: 'none',
          max_party_size: 8,
        }),
        makeProduct({
          product_id: 'svc-b',
          product_kind: 'service',
          service_time_shape: 'days_range',
          is_contiguous: false,
          name: 'Group Day B',
          needs_pickup: false,
          hotel_offering: 'none',
          max_party_size: 8,
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: `a-${iso}`,
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])

      render(<App />)
      await waitFor(() => screen.getByText('Group Day A'))
      fireEvent.click(screen.getByRole('button', { name: /^Group Day A/ }))
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))
      await waitFor(() => expect(screen.getByText(/Pick your dates/i)).toBeInTheDocument())
      fireEvent.click(screen.getByRole('button', { name: 'One person more' }))
      fireEvent.click(screen.getByRole('button', { name: 'One person more' }))
      expect(screen.getByTestId('party-size-value')).toHaveTextContent('3')

      // Back out to the catalogue (dates → product detail → catalogue).
      fireEvent.click(screen.getByTestId('step-back-button'))
      await waitFor(() =>
        expect(screen.getByTestId('product-detail-step')).toBeInTheDocument(),
      )
      fireEvent.click(screen.getByTestId('step-back-button'))

      await waitFor(() => screen.getByText('Group Day B'))
      fireEvent.click(screen.getByRole('button', { name: /^Group Day B/ }))
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))
      await waitFor(() => expect(screen.getByText(/Pick your dates/i)).toBeInTheDocument())
      expect(screen.getByTestId('party-size-value')).toHaveTextContent('1')
    })
  })

  // landr-rmcsu.6: the operator's stored flow decides whether customers enter
  // participants before or after picking dates. Both orders, end to end, with a
  // remote-flow fixture (getProductFlow mock).
  describe('participants position from the remote flow (landr-rmcsu.6)', () => {
    const day1 = new Date()
    day1.setHours(12, 0, 0, 0)
    const day2 = new Date(day1)
    day2.setDate(day2.getDate() + 1)
    const iso = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const slotFor = (d: Date, seats: number) => ({
      availability_id: `a-${iso(d)}`,
      date: iso(d),
      start_time: null,
      end_time: null,
      capacity: 10,
      capacity_reserved: 10 - seats,
      available_seats: seats,
      status: 'open',
    })
    const setInput = (name: string, value: string) =>
      fireEvent.change(
        document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
        { target: { value } },
      )
    const value = (name: string) =>
      document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!.value

    function setup(steps: { kind: string; position: number }[]) {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'test-operator',
        expose_seats_to_customer: false,
      })
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-order',
          product_kind: 'service',
          service_time_shape: 'days_range',
          is_contiguous: false,
          name: 'Order Day',
          needs_pickup: false,
          hotel_offering: 'none',
          max_party_size: 8,
        }),
      ])
      // day2 has a single seat → short for a party of 2.
      mocks.getAvailability.mockResolvedValue([slotFor(day1, 10), slotFor(day2, 1)])
      mocks.getProductFlow.mockResolvedValue({ steps })
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'b-rmcsu-6',
        semantic_state: 'pending',
      })
    }

    function fillParty() {
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      setInput('participant_2_first_name', 'Grace')
      setInput('participant_2_last_name', 'Hopper')
      setInput('participant_2_phone', '+34600000002')
    }

    it('participants stored before selection: details first, then a seat-aware dates step without the stepper', async () => {
      setup([
        { kind: 'participants', position: 1 },
        { kind: 'selection', position: 2 },
      ])
      render(<App />)
      await waitFor(() => screen.getByText('Order Day'))
      fireEvent.click(screen.getByRole('button', { name: /^Order Day/ }))
      // The flow is fetched on the product page, so Book lands on details.
      await waitFor(() => expect(mocks.getProductFlow).toHaveBeenCalled())
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))

      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      expect(screen.queryByText(/Pick your dates/i)).not.toBeInTheDocument()
      // No dates yet → the sidebar shows no price ("—" / empty state).
      expect(
        within(screen.getByTestId('price-sidebar-desktop')).getByText(
          /Pick your options to see the price/i,
        ),
      ).toBeInTheDocument()
      expect(mocks.estimateBookingPrice).not.toHaveBeenCalled()
      fireEvent.click(screen.getByTestId('add-participant'))
      fillParty()
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // Dates come second: the group size is known, so no stepper, and the
      // calendar already judges days against the party of 2.
      await waitFor(() => expect(screen.getByText(/Pick your dates/i)).toBeInTheDocument())
      expect(screen.queryByTestId('party-size-value')).not.toBeInTheDocument()
      await waitFor(() =>
        expect(document.querySelector('button[data-short="true"]')).not.toBeNull(),
      )
      expect(document.querySelector('button[data-short="true"]')).toBeDisabled()
      // The breadcrumb follows the plan order: Participants before Dates.
      const trail = screen.getByTestId('step-breadcrumb').textContent ?? ''
      expect(trail.indexOf('Participants')).toBeGreaterThan(-1)
      expect(trail.indexOf('Participants')).toBeLessThan(trail.indexOf('Dates'))

      // Back from Dates returns to the participants, still filled in.
      fireEvent.click(screen.getByTestId('step-back-button'))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      expect(value('booker_first_name')).toBe('Ada')
      expect(value('participant_2_first_name')).toBe('Grace')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))
      await waitFor(() => expect(screen.getByText(/Pick your dates/i)).toBeInTheDocument())

      const enabled = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(enabled[0]!)
      fireEvent.click(screen.getByTestId('multi-day-step-submit'))

      // Dates were the second frame step → straight on to the middles.
      await passLanguageStep()
      await passAddressStep()
      fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const body = mocks.submitBooking.mock.calls[0]![0] as {
        participants: { first_name: string }[]
        products: { product_id: string; selected_days: string[] }[]
      }
      expect(body.participants.map((p) => p.first_name)).toEqual(['Ada', 'Grace'])
      expect(
        body.products.find((l) => l.product_id === 'svc-order')!.selected_days,
      ).toEqual([iso(day1)])
    })

    it('a start=dates embed opens on the participants step when they run first', async () => {
      setup([
        { kind: 'participants', position: 1 },
        { kind: 'selection', position: 2 },
      ])
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-order',
          slug: 'order-day',
          product_kind: 'service',
          service_time_shape: 'days_range',
          is_contiguous: false,
          name: 'Order Day',
          needs_pickup: false,
          hotel_offering: 'none',
          max_party_size: 8,
        }),
      ])
      window.history.replaceState(
        {}, '', `/?w=${MOCK_TOKEN}&product=order-day&start=dates`,
      )
      render(<App />)
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      // The first funnel step of a start=dates embed: nothing to go back to.
      expect(screen.queryByTestId('step-back-button')).not.toBeInTheDocument()
      fireEvent.click(screen.getByTestId('add-participant'))
      fillParty()
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))
      await waitFor(() => expect(screen.getByText(/Pick your dates/i)).toBeInTheDocument())
      expect(screen.queryByTestId('party-size-value')).not.toBeInTheDocument()
      // Dates → Participants is the whole trail (no product crumb).
      expect(screen.getByTestId('step-back-button')).toHaveTextContent('Participants')
    })

    it('participants stored after selection: today\'s flow — dates with the stepper, then details', async () => {
      setup([
        { kind: 'selection', position: 1 },
        { kind: 'participants', position: 2 },
      ])
      render(<App />)
      await waitFor(() => screen.getByText('Order Day'))
      fireEvent.click(screen.getByRole('button', { name: /^Order Day/ }))
      await waitFor(() => expect(mocks.getProductFlow).toHaveBeenCalled())
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))

      await waitFor(() => expect(screen.getByText(/Pick your dates/i)).toBeInTheDocument())
      expect(screen.getByTestId('party-size-value')).toHaveTextContent('1')
      const enabled = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(enabled[0]!)
      fireEvent.click(screen.getByTestId('multi-day-step-submit'))

      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      const trail = screen.getByTestId('step-breadcrumb').textContent ?? ''
      expect(trail.indexOf('Dates')).toBeLessThan(trail.indexOf('Participants'))
      fireEvent.click(screen.getByTestId('add-participant'))
      fillParty()
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))
      await passLanguageStep()
      await passAddressStep()
    })
  })

  // landr-71kz.10 — KEYSTONE: the remote product-flow DATA PATH. A product whose
  // operator-configured flow carries a `customer_declarations` custom_form module
  // must render that form via CustomFormStep (the 4 declaration checkboxes + the
  // language field for para42) and submit the answers as `form_responses`. This
  // is the end-to-end proof that App.tsx now fetches getProductFlow, threads the
  // remoteFlow into the step routing, and produces a custom-form step.
  describe('remote product-flow → custom-form data path (landr-71kz.10)', () => {
    async function pickProduct(name: string) {
      await waitFor(() => screen.getByText(name))
      fireEvent.click(screen.getByRole('button', { name: new RegExp('^' + name) }))
      const bookBtn = await screen.findByTestId('product-detail-book-cta')
      fireEvent.click(bookBtn)
    }

    it('renders the para42 declarations custom form and submits it as form_responses', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      const iso = today.toISOString().slice(0, 10)
      // The operator configured a custom_form flow for this product.
      mocks.getProductFlow.mockResolvedValue(declarationsFlow())
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-1',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Tandem Flight',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'bk-1',
        status: 'confirmed',
      })

      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )

      render(<App />)
      await pickProduct('Tandem Flight')

      // Dates → pick a date → Continue.
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))

      // Your details → fill booker → Continue.
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // KEYSTONE ASSERTION: the custom-form step renders (NOT straight to review).
      // The declaration checkbox + language field are both visible.
      await passLanguageStep()
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )
      expect(screen.getByTestId('cf-field-language')).toBeInTheDocument()
      expect(
        screen.getByText(/Eligibility declarations/i),
      ).toBeInTheDocument()

      // Tick the declaration + fill the language, then Continue.
      fireEvent.click(screen.getByTestId('cf-checkbox-license_valid-yes'))
      fireEvent.change(screen.getByTestId('cf-field-language'), {
        target: { value: 'en' },
      })
      fireEvent.click(screen.getByTestId('cf-submit'))

      // Review screen → confirm.
      await passAddressStep()
      fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }))

      // The submit payload carries the answers as form_responses.
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const submitBody = mocks.submitBooking.mock.calls[0]![0] as {
        form_responses?: {
          form_key: string
          answers: Record<string, unknown>
        }[]
      }
      expect(submitBody.form_responses).toBeDefined()
      const entry = submitBody.form_responses!.find(
        (r) => r.form_key === 'customer_declarations',
      )!
      expect(entry).toBeDefined()
      expect(entry.answers.license_valid).toEqual(['yes'])
      expect(entry.answers.language).toBe('en')
    })

    // landr-kcxx5.8: the submitted entries live in the persisted draft, so a
    // reload BETWEEN two custom forms keeps the first form's response. Without
    // it the submit carried only the last form and the API 422'd
    // form_responses_required.
    it('submits BOTH forms of a two-form product when the page is reloaded between them (landr-kcxx5.8)', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      const iso = today.toISOString().slice(0, 10)
      const base = declarationsFlow()
      mocks.getProductFlow.mockResolvedValue({
        steps: [
          ...base.steps,
          {
            kind: 'custom_form',
            position: 1,
            form: {
              key: 'weight_form',
              version: 1,
              name: 'Pilot weight',
              name_localized: null,
              fields: [
                {
                  key: 'weight_kg',
                  field_type: 'text',
                  label: 'Weight in kg',
                  label_localized: null,
                  help_text: null,
                  help_text_localized: null,
                  required: true,
                  position: 0,
                  options: null,
                  validation: null,
                  visibility_rule: null,
                },
              ],
            },
          },
        ],
      })
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-1',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Tandem Flight',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'bk-1',
        status: 'confirmed',
      })
      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )

      const rendered = render(<App />)
      await pickProduct('Tandem Flight')
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // Form 1: declarations.
      await passLanguageStep()
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )
      fireEvent.click(screen.getByTestId('cf-checkbox-license_valid-yes'))
      fireEvent.change(screen.getByTestId('cf-field-language'), {
        target: { value: 'en' },
      })
      fireEvent.click(screen.getByTestId('cf-submit'))

      // Form 2 is showing — now reload: in-memory state is gone, only the
      // sessionStorage draft survives.
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-weight_kg')).toBeInTheDocument(),
      )
      rendered.unmount()
      render(<App />)
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-weight_kg')).toBeInTheDocument(),
      )
      fireEvent.change(screen.getByTestId('cf-field-weight_kg'), {
        target: { value: '82' },
      })
      fireEvent.click(screen.getByTestId('cf-submit'))

      await passAddressStep()
      fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }))

      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const submitBody = mocks.submitBooking.mock.calls[0]![0] as {
        form_responses?: { form_key: string; answers: Record<string, unknown> }[]
      }
      const byKey = Object.fromEntries(
        (submitBody.form_responses ?? []).map((r) => [r.form_key, r]),
      )
      expect(Object.keys(byKey).sort()).toEqual([
        'customer_declarations',
        'weight_form',
      ])
      expect(byKey.customer_declarations!.answers.license_valid).toEqual(['yes'])
      expect(byKey.weight_form!.answers.weight_kg).toBe('82')
    })

    // Staff mode: the custom-form step defaults to "customer completes this".
    describe('staff mode: customer completes the custom form', () => {
      const staffToken = `${btoa(JSON.stringify({ operator_id: 'op-staff-1' }))}.sig`

      async function driveToCustomForm() {
        const today = new Date()
        today.setHours(12, 0, 0, 0)
        const iso = today.toISOString().slice(0, 10)
        window.history.replaceState(
          {},
          '',
          `/?w=${MOCK_TOKEN}&staff_session=${encodeURIComponent(staffToken)}`,
        )
        mocks.getProductFlow.mockResolvedValue(declarationsFlow())
        mocks.listProducts.mockResolvedValue([
          makeProduct({
            product_id: 'svc-1',
            product_kind: 'service',
            service_time_shape: 'single_date',
            name: 'Tandem Flight',
            needs_pickup: false,
            hotel_offering: 'none',
          }),
        ])
        mocks.getAvailability.mockResolvedValue([
          {
            availability_id: 'a-1',
            date: iso,
            start_time: null,
            end_time: null,
            capacity: 10,
            capacity_reserved: 0,
            available_seats: 10,
            status: 'open',
          },
        ])
        mocks.submitStaffBooking.mockResolvedValue({
          booking_id: 'bk-staff-1',
          semantic_state: 'pending',
          customer_details_pending: true,
        })
        const setInput = (name: string, value: string) =>
          fireEvent.change(
            document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
            { target: { value } },
          )
        const rendered = render(<App />)
        await waitFor(() => screen.getByText('Tandem Flight'))
        fireEvent.click(screen.getByRole('button', { name: /^Tandem Flight/ }))
        fireEvent.click(await screen.findByTestId('product-detail-book-cta'))
        await waitFor(() =>
          expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
        )
        const dayButtons = screen
          .getAllByRole('gridcell')
          .map((c) => c.querySelector('button'))
          .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
        fireEvent.click(dayButtons[0]!)
        fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
        await waitFor(() =>
          expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
        )
        setInput('booker_first_name', 'Ada')
        setInput('booker_last_name', 'Lovelace')
        setInput('booker_email', 'ada@example.com')
        setInput('booker_phone', '+34 600000000')
        fireEvent.click(screen.getByRole('button', { name: /continue/i }))
        await passLanguageStep()
        await waitFor(() =>
          expect(screen.getByTestId('cf-customer-completes')).toBeInTheDocument(),
        )
        return rendered
      }

      it('defaults to the compact card, skips the form and sends customer_completes_forms', async () => {
        await driveToCustomForm()
        // The form itself is not asked of the operator.
        expect(screen.queryByTestId('cf-field-license_valid')).toBeNull()
        fireEvent.click(screen.getByTestId('cf-submit'))

        await passAddressStep()
        expect(screen.getByTestId('review-customer-completes')).toHaveTextContent(
          /Customer completes:.*Eligibility declarations/i,
        )
        fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }))

        await waitFor(() => expect(mocks.submitStaffBooking).toHaveBeenCalled())
        expect(mocks.submitBooking).not.toHaveBeenCalled()
        const [operatorId, body] = mocks.submitStaffBooking.mock.calls[0]! as [
          string,
          { customer_completes_forms?: boolean; form_responses?: unknown },
        ]
        expect(operatorId).toBe('op-staff-1')
        expect(body.customer_completes_forms).toBe(true)
        expect(body).not.toHaveProperty('form_responses')
      })

      it('survives a reload: the flag is still sent and the deferred form has no response', async () => {
        const rendered = await driveToCustomForm()
        fireEvent.click(screen.getByTestId('cf-submit'))
        await passAddressStep()
        // Reload: in-memory state is gone, only sessionStorage survives.
        rendered.unmount()
        render(<App />)
        await waitFor(() =>
          expect(screen.getByText(/review your booking/i)).toBeInTheDocument(),
        )
        expect(screen.getByTestId('review-customer-completes')).toHaveTextContent(
          /Customer completes:.*Eligibility declarations/i,
        )
        fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }))

        await waitFor(() => expect(mocks.submitStaffBooking).toHaveBeenCalled())
        const body = mocks.submitStaffBooking.mock.calls[0]![1] as {
          customer_completes_forms?: boolean
          form_responses?: unknown
        }
        expect(body.customer_completes_forms).toBe(true)
        expect(body).not.toHaveProperty('form_responses')
      })

      it('"Fill in now instead" submits the answers as form_responses', async () => {
        await driveToCustomForm()
        fireEvent.click(screen.getByTestId('cf-fill-in-now'))
        await waitFor(() =>
          expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
        )
        fireEvent.click(screen.getByTestId('cf-checkbox-license_valid-yes'))
        fireEvent.change(screen.getByTestId('cf-field-language'), {
          target: { value: 'en' },
        })
        fireEvent.click(screen.getByTestId('cf-submit'))

        await passAddressStep()
        expect(screen.queryByTestId('review-customer-completes')).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }))

        await waitFor(() => expect(mocks.submitStaffBooking).toHaveBeenCalled())
        const body = mocks.submitStaffBooking.mock.calls[0]![1] as {
          customer_completes_forms?: boolean
          form_responses?: { form_key: string; answers: Record<string, unknown> }[]
        }
        // Always sent in staff mode: the API computes what is still pending
        // (nothing here — the operator filled the only form in).
        expect(body.customer_completes_forms).toBe(true)
        const entry = body.form_responses!.find(
          (r) => r.form_key === 'customer_declarations',
        )!
        expect(entry.answers.license_valid).toEqual(['yes'])
      })
    })

    it('zero-config product (no remote flow) goes straight to review — identical legacy flow', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      const iso = today.toISOString().slice(0, 10)
      // Default mock returns {steps: null} → legacy plan → no custom-form step.
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-2',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Solo Lesson',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])

      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )

      render(<App />)
      await pickProduct('Solo Lesson')

      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))

      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // Straight to review — no custom-form step is produced.
      await passLanguageStep()
      await passAddressStep()
      expect(screen.queryByTestId('cf-submit')).not.toBeInTheDocument()
    })

    // landr-rw8i2: the billing address is its own step right before the
    // read-only Review.
    it('collects the billing address on its own Address step before a read-only Review', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      const iso = today.toISOString().slice(0, 10)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-addr',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Solo Lesson',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )

      render(<App />)
      await pickProduct('Solo Lesson')
      await waitFor(() => expect(screen.getByText(/Pick a date/i)).toBeInTheDocument())
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))
      await passLanguageStep()

      // The Address step: breadcrumb … Language › Address, Next greyed out.
      const next = await screen.findByTestId('address-step-submit')
      expect(screen.queryByText(/review your booking/i)).not.toBeInTheDocument()
      const crumbs = within(screen.getByTestId('step-breadcrumb'))
        .getAllByRole('listitem')
        .map((li) => li.textContent)
      expect(crumbs.slice(-3)).toEqual(['Participants', 'Language', 'Address'])
      expect(next).toBeEnabled()
      expect(document.getElementById('address-step-gate')).toHaveTextContent(
        'Fill in street, postal code, city and country to continue.',
      )
      // Required fields one by one: a tap does not advance until the last one. The
      // country is set explicitly first: its async guess would otherwise race
      // the assertions below.
      fireEvent.change(document.querySelector('[name="booker_billing_country"]')!, {
        target: { value: 'ES' },
      })
      setInput('booker_billing_address_line1', 'Calle Mayor 1')
      setInput('booker_billing_postal_code', '28013')
      fireEvent.click(next)
      expect(screen.queryByText(/review your booking/i)).not.toBeInTheDocument()
      setInput('booker_billing_city', 'Madrid')
      expect(next).toBeEnabled()
      fireEvent.click(next)

      // Review: the full trail ends … Address › Review; only a summary, no
      // billing inputs; the note is the last thing before Confirm.
      await waitFor(() =>
        expect(screen.getByText(/review your booking/i)).toBeInTheDocument(),
      )
      const reviewCrumbs = within(screen.getByTestId('step-breadcrumb'))
        .getAllByRole('listitem')
        .map((li) => li.textContent)
      expect(reviewCrumbs.slice(-4)).toEqual(['Participants', 'Language', 'Address', 'Review'])
      expect(screen.getByTestId('review-billing')).toHaveTextContent('Calle Mayor 1')
      expect(screen.getByTestId('review-billing')).toHaveTextContent('28013 Madrid')
      expect(document.querySelector('[name^="booker_billing"]')).toBeNull()
      expect(screen.queryByText(/enter your billing address/i)).not.toBeInTheDocument()
      const inputs = [...document.querySelectorAll('input, select, textarea')].filter(
        (el) => !el.closest('[data-testid="customer-comment-section"]'),
      )
      expect(inputs).toHaveLength(0)
      const confirm = screen.getByRole('button', { name: /confirm booking/i })
      expect(confirm).toBeEnabled()
      // The (collapsed) note sits directly above the Confirm box.
      expect(screen.getByTestId('customer-comment-reveal-add').nextElementSibling).toBe(
        confirm.closest('[data-next-action]'),
      )

      // "Edit" on the summary goes back to the Address step, values intact.
      fireEvent.click(screen.getByTestId('review-billing-edit'))
      await screen.findByTestId('address-step-submit')
      expect(
        document.querySelector<HTMLInputElement>('[name="booker_billing_city"]'),
      ).toHaveValue('Madrid')
      expect(screen.getByTestId('address-step-submit')).toBeEnabled()
    })

    it('collects documents on Details and the second language on Language; Review only summarises both (landr-kq0l4)', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      const iso = today.toISOString().slice(0, 10)
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-docs',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Solo Lesson',
          needs_pickup: false,
          hotel_offering: 'none',
          guide_languages: ['en', 'de', 'es', 'fr'],
          requires_verification: true,
          waiver_text_localized: { en: 'At my own risk.' },
          second_language_mode: 'always',
          second_language_options: 'all',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )

      render(<App />)
      await pickProduct('Solo Lesson')
      await waitFor(() => expect(screen.getByText(/Pick a date/i)).toBeInTheDocument())
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )

      // Details: the documents live here; Continue waits for them.
      expect(screen.getByTestId('verification-fields')).toBeInTheDocument()
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      fireEvent.click(screen.getByTestId('details-step-submit'))
      expect(screen.getByTestId('details-step-gate')).toHaveTextContent(/Add both documents/)
      expect(screen.queryByTestId('participant-language-board')).not.toBeInTheDocument()
      const upload = (id: string, f: File) =>
        fireEvent.change(screen.getByTestId(id), { target: { files: [f] } })
      upload('verification-licence', new File(['x'], 'licence.jpg', { type: 'image/jpeg' }))
      upload('verification-insurance', new File(['x'], 'insurance.pdf', { type: 'application/pdf' }))
      fireEvent.change(screen.getByTestId('verification-signature'), {
        target: { value: 'Ada Lovelace' },
      })
      fireEvent.click(screen.getByTestId('verification-accept'))
      fireEvent.click(screen.getByTestId('details-step-submit'))

      // Language: the second-language question is asked here, gating Continue.
      await screen.findByTestId('participant-language-board')
      fireEvent.click(screen.getByTestId('lang-add-en'))
      await screen.findByTestId('second-language-questions')
      await waitFor(() =>
        expect(screen.getByTestId('language-step-submit')).toBeDisabled(),
      )
      fireEvent.click(screen.getByTestId('second-language-0-de'))
      await waitFor(() =>
        expect(screen.getByTestId('language-step-submit')).toBeEnabled(),
      )
      fireEvent.click(screen.getByTestId('language-step-submit'))

      // Address, then the read-only Review.
      await screen.findByTestId('address-step-submit')
      fireEvent.change(document.querySelector('[name="booker_billing_country"]')!, {
        target: { value: 'ES' },
      })
      setInput('booker_billing_address_line1', 'Calle Mayor 1')
      setInput('booker_billing_postal_code', '28013')
      setInput('booker_billing_city', 'Madrid')
      fireEvent.click(screen.getByTestId('address-step-submit'))
      await waitFor(() =>
        expect(screen.getByText(/review your booking/i)).toBeInTheDocument(),
      )
      const inputs = [...document.querySelectorAll('input, select, textarea')].filter(
        (el) => !el.closest('[data-testid="customer-comment-section"]'),
      )
      expect(inputs).toHaveLength(0)
      expect(screen.getByTestId('review-verification')).toHaveTextContent('licence.jpg')
      expect(screen.getByTestId('review-verification')).toHaveTextContent('Signed by Ada Lovelace')
      expect(screen.getByTestId('review-second-language-0')).toHaveTextContent(/German/)
      expect(screen.getByRole('button', { name: /confirm booking/i })).toBeEnabled()

      // "Edit" on the documents goes to Details (values kept) and Continue
      // comes straight back to the same Review.
      fireEvent.click(screen.getByTestId('review-verification-edit'))
      await screen.findByTestId('verification-fields')
      expect(screen.getByTestId('verification-signature')).toHaveValue('Ada Lovelace')
      expect(screen.getByTestId('details-step-gate')).toHaveTextContent(/ready/i)
      fireEvent.click(screen.getByTestId('details-step-submit'))
      await waitFor(() =>
        expect(screen.getByText(/review your booking/i)).toBeInTheDocument(),
      )
      expect(screen.getByTestId('review-verification')).toHaveTextContent('licence.jpg')

      // "Edit" on the second language goes to the Language step and back.
      fireEvent.click(screen.getByTestId('review-second-language-edit'))
      await screen.findByTestId('participant-language-board')
      expect(screen.getByTestId('second-language-0-de')).toBeChecked()
      fireEvent.click(screen.getByTestId('language-step-submit'))
      await waitFor(() =>
        expect(screen.getByText(/review your booking/i)).toBeInTheDocument(),
      )
      expect(screen.getByTestId('review-second-language-0')).toHaveTextContent(/German/)
    })

    it('a malformed / failed flow fetch falls back to the legacy plan and NEVER blanks the widget', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      const iso = today.toISOString().slice(0, 10)
      // getProductFlow rejects — App must swallow it and degrade to the legacy
      // plan (no error boundary — bd memory landr-9ut4).
      mocks.getProductFlow.mockRejectedValue(new Error('boom'))
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-3',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Solo Lesson',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])

      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )

      render(<App />)
      await pickProduct('Solo Lesson')

      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))

      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // The widget still works — straight to review, no custom-form, no crash.
      await passLanguageStep()
      await passAddressStep()
      expect(screen.queryByTestId('cf-submit')).not.toBeInTheDocument()
    })

    // landr-iyyf REGRESSION: a still-in-flight ensureProductFlow fetch must NOT
    // let the pre-review transition race ahead and silently skip a configured
    // custom-form (declarations) step. Before the fix, `flowForProduct` read
    // whatever `remoteFlow` happened to hold at Continue-click time — which,
    // mid-race, is indistinguishable from "operator configured no custom
    // forms" — so the widget landed straight on the review screen instead of
    // waiting for the flow. This holds getProductFlow's promise open past the
    // Continue click and asserts (1) the "Checking your booking
    // requirements…" gate appears and the transition is held, (2) once the
    // flow resolves, the custom-form step renders correctly instead of the
    // race having skipped it.
    it('holds the pre-review transition (loading gate) while the flow fetch is still in flight, then routes into the custom form once it resolves', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      const iso = today.toISOString().slice(0, 10)

      // landr-iyyf: CustomFormStep independently re-fetches the flow itself
      // once mounted (for the field defs) — so "resolve the flow" must mean
      // "every call from now on resolves immediately", not just the single
      // in-flight call App's ensureProductFlow made. `flowReady` flips once
      // and `releaseFirstFlow` unblocks whichever call was pending at that
      // point; any LATER call (CustomFormStep's) sees `flowReady` already
      // true and resolves straight away.
      let flowReady = false
      let releaseFirstFlow: (() => void) | undefined
      mocks.getProductFlow.mockImplementation(
        () =>
          new Promise((resolve) => {
            if (flowReady) {
              resolve(declarationsFlow())
              return
            }
            releaseFirstFlow = () => resolve(declarationsFlow())
          }),
      )
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-race',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Race Flight',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])

      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )

      render(<App />)
      await pickProduct('Race Flight')

      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))

      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // The flow fetch is still in flight (releaseFirstFlow not yet called) —
      // the widget must hold on the loading gate, NOT jump to review.
      await waitFor(() =>
        expect(screen.getByTestId('flow-readiness-gate')).toBeInTheDocument(),
      )
      expect(screen.queryByText(/review your booking/i)).not.toBeInTheDocument()
      expect(screen.queryByTestId('cf-field-license_valid')).not.toBeInTheDocument()

      // The flow resolves — the operator DID configure a required declarations
      // custom form. The gate must clear and route into it (not review).
      flowReady = true
      releaseFirstFlow!()
      await passLanguageStep()
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )
      expect(screen.queryByTestId('flow-readiness-gate')).not.toBeInTheDocument()
      expect(screen.queryByText(/review your booking/i)).not.toBeInTheDocument()
    })

    // landr-db45 REGRESSION: before this fix, App and CustomFormStep each
    // fetched public_get_product_flow independently with no shared cache.
    // App's fetch (via ensureProductFlow/withResolvedFlow) resolves the
    // custom-form step correctly, but CustomFormStep's OWN separate fetch —
    // fired again on mount — could transiently fail. That set CustomFormStep's
    // `fetchError` and permanently disabled Continue, stranding the customer
    // on a forward dead-end (Back still worked; Continue never would). This
    // proves the fix: CustomFormStep now reuses the flow App already
    // resolved (threaded down as a prop) instead of re-fetching, so a getProductFlow
    // failure AFTER the initial resolution can no longer reach this step at all.
    it('Continue stays enabled even when a later independent getProductFlow call would fail (no second fetch on the happy path)', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      const iso = today.toISOString().slice(0, 10)

      // First call (App's ensureProductFlow) resolves with the declarations
      // flow. EVERY call after that rejects — simulating the flaky-second-
      // fetch this ticket closes. Pre-fix, CustomFormStep's own mount-time
      // fetch would be exactly one of those later, failing calls.
      let calls = 0
      mocks.getProductFlow.mockImplementation(() => {
        calls += 1
        if (calls === 1) return Promise.resolve(declarationsFlow())
        return Promise.reject(new Error('network blip'))
      })
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-db45',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Flaky Flight',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'bk-1',
        status: 'confirmed',
      })

      const setInput = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )

      render(<App />)
      await pickProduct('Flaky Flight')

      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))

      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // The custom-form step renders from App's already-resolved flow — no
      // fetch error, even though any FURTHER getProductFlow call would fail.
      await passLanguageStep()
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )
      expect(screen.queryByTestId('cf-fetch-error')).not.toBeInTheDocument()
      expect(screen.queryByTestId('cf-loading')).not.toBeInTheDocument()

      // Fill in the form and confirm Continue actually works end-to-end —
      // not just "not visibly disabled".
      fireEvent.click(screen.getByTestId('cf-checkbox-license_valid-yes'))
      fireEvent.change(screen.getByTestId('cf-field-language'), {
        target: { value: 'en' },
      })
      const submitButton = screen.getByTestId('cf-submit')
      expect(submitButton).not.toBeDisabled()
      fireEvent.click(submitButton)

      await passAddressStep()

      // Only App's single fetch happened — CustomFormStep never re-fetched.
      expect(calls).toBe(1)
    })
  })

  // landr-iyyf fix-forward: MEDIUM 1 (flowFetchesRef promise cache never
  // cleared on restart) + MEDIUM 2 (mergeCapturedDraft's customFormAnswers
  // survives a product switch). Both reuse the para42-shaped declarations
  // flow from the describe block above.
  describe('landr-iyyf fix-forward: flow cache + draft product-scoping', () => {
    async function pickProduct(name: string) {
      await waitFor(() => screen.getByText(name))
      fireEvent.click(screen.getByRole('button', { name: new RegExp('^' + name) }))
      const bookBtn = await screen.findByTestId('product-detail-book-cta')
      fireEvent.click(bookBtn)
    }

    const setInput = (name: string, value: string) =>
      fireEvent.change(
        document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
        { target: { value } },
      )

    // Pick a date, then fill + confirm the booker on DetailsStep. Lands on
    // whatever comes next (the custom-form step, for every product used here).
    async function fillDateThenBookerDetails() {
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const dayButtons = screen
        .getAllByRole('gridcell')
        .map((c) => c.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(dayButtons[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))

      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      setInput('booker_first_name', 'Ada')
      setInput('booker_last_name', 'Lovelace')
      setInput('booker_email', 'ada@example.com')
      setInput('booker_phone', '+34 600000000')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))
    }

    it('MEDIUM 1: repeat-booking the SAME product after a full restart re-resolves the flow', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      const iso = today.toISOString().slice(0, 10)
      mocks.getProductFlow.mockResolvedValue(declarationsFlow())
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-repeat',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Repeat Flight',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'bk-1',
        status: 'confirmed',
      })

      render(<App />)
      await pickProduct('Repeat Flight')
      await fillDateThenBookerDetails()

      // First pass: the custom form renders (the flow was fetched fresh).
      await passLanguageStep()
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )
      const callsAfterFirstFetch = mocks.getProductFlow.mock.calls.length
      expect(callsAfterFirstFetch).toBeGreaterThan(0)

      fireEvent.click(screen.getByTestId('cf-checkbox-license_valid-yes'))
      fireEvent.change(screen.getByTestId('cf-field-language'), {
        target: { value: 'en' },
      })
      fireEvent.click(screen.getByTestId('cf-submit'))

      await passAddressStep()
      fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())

      // Restart via "Make another booking" — a full reset (goToProductStep).
      fireEvent.click(
        await screen.findByRole('button', { name: /make another booking/i }),
      )

      // Pick the SAME product again.
      await pickProduct('Repeat Flight')
      await fillDateThenBookerDetails()

      // landr-iyyf fix-forward: the flow must be RE-FETCHED (the promise
      // cache was cleared alongside `remoteFlow`) and the custom-form step
      // must render again. Before the fix, the stale settled promise in
      // flowFetchesRef never re-populated `remoteFlow` on this second pass,
      // so the widget silently degraded to the legacy plan and skipped
      // straight to the review screen — even though the product has a
      // required custom form.
      await passLanguageStep()
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )
      expect(mocks.getProductFlow.mock.calls.length).toBeGreaterThan(
        callsAfterFirstFetch,
      )
    })

    it('MEDIUM 2: switching products after backing out via the product breadcrumb clears foreign customFormAnswers', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      const iso = today.toISOString().slice(0, 10)
      // Both products share the SAME custom-form key (e.g. an operator-wide
      // declarations form reused across products — the para42 pattern) so a
      // leak would be directly observable as pre-filled answers on B's step.
      mocks.getProductFlow.mockResolvedValue(declarationsFlow())
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_id: 'svc-a',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Product A',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
        makeProduct({
          product_id: 'svc-b',
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Product B',
          needs_pickup: false,
          hotel_offering: 'none',
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: iso,
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])

      render(<App />)
      await pickProduct('Product A')
      await fillDateThenBookerDetails()

      // Fill + confirm Product A's custom form — writes
      // bookingDraft.customFormAnswers.customer_declarations.
      await passLanguageStep()
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )
      fireEvent.click(screen.getByTestId('cf-checkbox-license_valid-yes'))
      fireEvent.change(screen.getByTestId('cf-field-language'), {
        target: { value: 'en' },
      })
      fireEvent.click(screen.getByTestId('cf-submit'))

      await passAddressStep()

      // Jump back to the "product" breadcrumb crumb — the reachable path back
      // to ProductDetailStep WITHOUT a full restart (every step-by-step Back
      // press instead terminates in goToProductStep via the Dates picker).
      fireEvent.click(await screen.findByTestId('breadcrumb-product-detail'))
      await waitFor(() =>
        expect(screen.getByTestId('product-detail-step')).toBeInTheDocument(),
      )

      // Back out to pick-product WITHOUT a full restart — bookingDraft (and
      // its customFormAnswers) must survive this hop by design (landr-nmed).
      fireEvent.click(screen.getByTestId('step-back-button'))

      // Pick the DIFFERENT product B.
      await pickProduct('Product B')
      await fillDateThenBookerDetails()

      // landr-iyyf fix-forward: Product B's custom-form step (same form_key
      // as A's) must NOT be pre-filled with Product A's stale answers.
      await passLanguageStep()
      await waitFor(() =>
        expect(screen.getByTestId('cf-field-license_valid')).toBeInTheDocument(),
      )
      expect(
        screen.getByTestId('cf-checkbox-license_valid-yes'),
      ).toHaveAttribute('aria-checked', 'false')
      expect(screen.getByTestId('cf-field-language')).toHaveValue('')
    })
  })

  // landr-2mgl: reload-resilient booking progress. A mobile pull-to-refresh
  // (or any intentional reload) remounts <App /> from scratch; these cover
  // the overscroll guard that stops the accidental reload + the
  // sessionStorage restore that survives an intentional one.
  describe('reload resilience (landr-2mgl)', () => {
    it('applies overscroll-y-contain to the widget root scroll container', async () => {
      mocks.listProducts.mockResolvedValue([])
      render(<App />)
      await waitFor(() => {
        expect(screen.getByTestId('widget-root')).toBeInTheDocument()
      })
      // The class is what stops a stray top-of-page swipe from triggering
      // the browser's pull-to-refresh (which reloads the iframe).
      expect(screen.getByTestId('widget-root').className).toContain(
        'overscroll-y-contain',
      )
    })

    it('restores a mid-funnel step from sessionStorage on mount (survived a reload)', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({ product_id: 'p-1', slug: 'tandem', name: 'Tandem' }),
      ])
      // Simulate the snapshot a previous render persisted: the customer was
      // on the details step with a product + dates already committed.
      window.sessionStorage.setItem(
        BOOKING_PROGRESS_STORAGE_KEY,
        JSON.stringify({ token: MOCK_TOKEN,
          step: {
            name: 'details',
            product: makeProduct({
              product_id: 'p-1',
              slug: 'tandem',
              name: 'Tandem',
              service_time_shape: 'days_range',
            }),
            selection: { kind: 'days', selectedDays: ['2026-07-01'] },
          },
          bookingDraft: {},
        }),
      )
      render(<App />)
      // Restored straight to the DetailsStep (booker contact form), NOT the
      // product list — the reload did not wipe progress. (The product name
      // legitimately appears in the breadcrumb here, so the booker input is
      // the unambiguous proof we landed mid-funnel.)
      await waitFor(() => {
        expect(
          document.querySelector('input[name="booker_first_name"]'),
        ).toBeInTheDocument()
      })
      // We are past the catalogue — neither the grid nor list product
      // surface is rendered (the restore landed us mid-funnel, not at start).
      expect(screen.queryByTestId('product-grid')).not.toBeInTheDocument()
      expect(screen.queryByTestId('product-list')).not.toBeInTheDocument()
    })

    it('never restores a draft another widget token wrote (landr-6iroq)', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({ product_id: 'p-1', slug: 'tandem', name: 'Tandem' }),
      ])
      // Same origin, same tab: another operator's embed (e.g. a sister
      // apartment with the same product slug) left its draft behind.
      window.sessionStorage.setItem(
        BOOKING_PROGRESS_STORAGE_KEY,
        JSON.stringify({ token: 'another-operators-token',
          step: {
            name: 'details',
            product: makeProduct({ product_id: 'p-other', slug: 'tandem', name: 'Tandem', service_time_shape: 'days_range' }),
            selection: { kind: 'days', selectedDays: ['2026-07-01'] },
          },
          bookingDraft: {},
        }),
      )
      render(<App />)
      await waitFor(() => {
        expect(screen.queryByTestId('product-grid') ?? screen.queryByTestId('product-list')).toBeInTheDocument()
      })
      expect(document.querySelector('input[name="booker_first_name"]')).not.toBeInTheDocument()
    })

    it('fresh=1 skips the restore, clears storage and strips the param (staff Add-booking)', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({ product_id: 'p-1', slug: 'tandem', name: 'Tandem' }),
      ])
      window.sessionStorage.setItem(
        BOOKING_PROGRESS_STORAGE_KEY,
        JSON.stringify({ token: MOCK_TOKEN,
          step: {
            name: 'details',
            product: makeProduct({
              product_id: 'p-1',
              slug: 'tandem',
              name: 'Tandem',
              service_time_shape: 'days_range',
            }),
            selection: { kind: 'days', selectedDays: ['2026-07-01'] },
          },
          bookingDraft: {},
        }),
      )
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&fresh=1`)
      render(<App />)
      // Starts at the catalogue, NOT on the stale details step.
      await waitFor(() => {
        expect(
          screen.queryByTestId('product-grid') ??
            screen.queryByTestId('product-list'),
        ).toBeInTheDocument()
      })
      expect(
        document.querySelector('input[name="booker_first_name"]'),
      ).not.toBeInTheDocument()
      expect(window.sessionStorage.getItem(BOOKING_PROGRESS_STORAGE_KEY)).toBeNull()
      expect(window.location.search).toBe(`?w=${MOCK_TOKEN}`)
    })

    // landr-31fq: a genuine sessionStorage reload-restore repopulates
    // step.booker.email (persisted) but NEVER memberPerkOtp (App.tsx's bare
    // in-memory useState — deliberately excluded from the persisted
    // Step/BookingDraft, see its own doc). Before this fix, DetailsStep's
    // dedup ref was seeded "already requested" purely from the restored
    // email, permanently blocking any further OTP request for that email —
    // even re-blurring the unchanged, restored address was a silent no-op,
    // and there is no resend affordance anywhere in the UI. This differs
    // from the existing "Back-restore" coverage (DetailsStep.test.tsx),
    // which simulates a same-render Back-nav where App.tsx's memberPerkOtp
    // state is still live — a real reload wipes it, which is the case that
    // matters here.
    it('re-arms the member-perk OTP request after a real reload-restore, not just same-render Back-nav (landr-31fq)', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        has_member_perks: true,
      })
      mocks.listProducts.mockResolvedValue([
        makeProduct({ product_id: 'p-1', slug: 'tandem', name: 'Tandem' }),
      ])
      mocks.requestSubscriptionPerkOtp.mockResolvedValue({ ok: true })
      // Simulate the sessionStorage blob a REAL reload leaves behind: the
      // customer had already blurred their email (an OTP request fired on
      // the forward pass) before reloading. step.booker survives the
      // reload via the persisted Step union; memberPerkOtp never does —
      // there is no field for it here because App.tsx never persists it.
      window.sessionStorage.setItem(
        BOOKING_PROGRESS_STORAGE_KEY,
        JSON.stringify({ token: MOCK_TOKEN,
          step: {
            name: 'details',
            product: makeProduct({
              product_id: 'p-1',
              slug: 'tandem',
              name: 'Tandem',
              service_time_shape: 'days_range',
            }),
            selection: { kind: 'days', selectedDays: ['2026-07-01'] },
            booker: {
              first_name: 'Ada',
              last_name: 'Lovelace',
              email: 'ada@example.com',
              phone: '+34600000000',
            },
          },
          bookingDraft: {},
        }),
      )

      render(<App />)
      await waitFor(() => {
        expect(
          document.querySelector('input[name="booker_first_name"]'),
        ).toBeInTheDocument()
      })
      // The code field reappears immediately (email was restored) even
      // though no request has fired yet in THIS render tree. It needs
      // has_member_perks, so wait for the settings too.
      expect(
        await screen.findByTestId('member-perk-otp-section'),
      ).toBeInTheDocument()
      expect(mocks.requestSubscriptionPerkOtp).not.toHaveBeenCalled()

      // Re-blurring the SAME, unchanged, restored email must fire a fresh
      // request — pre-fix this was a permanent no-op because the dedup ref
      // was seeded as "already sent" purely from the restored email.
      fireEvent.blur(
        document.querySelector<HTMLInputElement>(
          'input[name="booker_email"]',
        )!,
      )
      await waitFor(() =>
        expect(mocks.requestSubscriptionPerkOtp).toHaveBeenCalledWith(
          MOCK_TOKEN,
          'ada@example.com',
        ),
      )
    })

    it('does NOT restore a snapshot of another product when a ?product= deep link is present', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&product=tandem`)
      mocks.listProducts.mockResolvedValue([
        makeProduct({ product_id: 'p-1', slug: 'tandem', name: 'Tandem' }),
      ])
      // A snapshot of ANOTHER product must lose to the deep link.
      window.sessionStorage.setItem(
        BOOKING_PROGRESS_STORAGE_KEY,
        JSON.stringify({ token: MOCK_TOKEN,
          step: {
            name: 'details',
            product: makeProduct({ product_id: 'p-2', slug: 'other' }),
            selection: { kind: 'days', selectedDays: ['2026-07-01'] },
          },
          bookingDraft: {},
        }),
      )
      render(<App />)
      // The deep link drives entry to the product-detail surface, not the
      // restored details step — no booker form on first paint.
      await settingsApplied()
      expect(
        document.querySelector('input[name="booker_first_name"]'),
      ).not.toBeInTheDocument()
    })

    it('restores the draft of the SAME product on a ?product= deep link (landr-qhv5k.11)', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&product=tandem`)
      mocks.listProducts.mockResolvedValue([
        makeProduct({ product_id: 'p-1', slug: 'tandem', name: 'Tandem' }),
      ])
      window.sessionStorage.setItem(
        BOOKING_PROGRESS_STORAGE_KEY,
        JSON.stringify({ token: MOCK_TOKEN,
          step: {
            name: 'details',
            product: makeProduct({ product_id: 'p-1', slug: 'tandem' }),
            selection: { kind: 'days', selectedDays: ['2026-07-01'] },
          },
          bookingDraft: {},
        }),
      )
      render(<App />)
      await waitFor(() => {
        expect(
          document.querySelector('input[name="booker_first_name"]'),
        ).toBeInTheDocument()
      })
    })
  })

  // landr-1kk.5: Stripe redirects back to the widget's OWN base URL
  // (?w=…&member=1/cancelled) rather than a token-addressed path, so this
  // branches on a query param instead of `detectRoute`'s pathname — mirrors
  // the cancel/offer/pay/reply route tests above, just for a query-param
  // "route".
  describe('membership checkout return (?member=, landr-1kk.5)', () => {
    it('renders MembershipReturnPage(success) on ?member=1 without fetching operator/product data', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&member=1`)
      render(<App />)
      expect(
        await screen.findByTestId('membership-return-success'),
      ).toBeInTheDocument()
      expect(mocks.getOperatorSettings).not.toHaveBeenCalled()
      expect(mocks.listProducts).not.toHaveBeenCalled()
    })

    it('renders MembershipReturnPage(cancelled) on ?member=cancelled', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&member=cancelled`)
      render(<App />)
      expect(
        await screen.findByTestId('membership-return-cancelled'),
      ).toBeInTheDocument()
      expect(mocks.getOperatorSettings).not.toHaveBeenCalled()
    })

    it('an unrecognised ?member= value falls through to the normal booking flow', async () => {
      window.history.replaceState({}, '', `/?w=${MOCK_TOKEN}&member=bogus`)
      mocks.listProducts.mockResolvedValue([])
      render(<App />)
      await waitFor(() => {
        expect(mocks.getOperatorSettings).toHaveBeenCalledWith(MOCK_TOKEN)
      })
      expect(
        screen.queryByTestId('membership-return-success'),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByTestId('membership-return-cancelled'),
      ).not.toBeInTheDocument()
    })
  })
  // ── landr-pv2r1: "any language" products (guide_languages = []) ────────────
  //
  // Epic decision E3: an unrestricted product skips the per-participant
  // language step entirely, and no language assigned for an earlier
  // restricted product may leak into its submit body.
  describe('any-language products (landr-pv2r1)', () => {
    const openDay = () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      return [
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ]
    }

    async function pickProduct(name: string) {
      await waitFor(() => screen.getByText(name))
      fireEvent.click(screen.getByRole('button', { name: new RegExp('^' + name) }))
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))
    }

    async function fillDateThenBooker() {
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const days = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(days[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      const setField = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      setField('booker_first_name', 'Ada')
      setField('booker_last_name', 'Lovelace')
      setField('booker_email', 'ada@example.com')
      setField('booker_phone', '+34600000001')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))
    }

    type Body = {
      participants: Array<Record<string, unknown>>
      customer_languages?: string[]
    }

    beforeEach(() => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
      })
      mocks.getProductFlow.mockResolvedValue({ steps: null })
      mocks.getAvailability.mockResolvedValue(openDay())
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'b-any',
        semantic_state: 'pending',
      })
    })

    it('never shows the language step and submits no participant languages', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Any Tandem',
          needs_pickup: false,
          hotel_offering: 'none',
          guide_languages: [],
        }),
      ])
      render(<App />)
      await pickProduct('Any Tandem')
      await fillDateThenBooker()

      // Straight from details to review — no board, no language crumb.
      await passAddressStep()
      expect(screen.queryByTestId('participant-language-board')).not.toBeInTheDocument()
      expect(screen.queryByTestId('review-participant-language-0')).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const body = mocks.submitBooking.mock.calls[0][0] as Body
      expect(body.participants[0]).toMatchObject({ first_name: 'Ada' })
      expect(body.participants[0]).not.toHaveProperty('language')
      expect(body).not.toHaveProperty('customer_languages')
    })

    it('carries boarding, start and the minimum notice to review and success screen', async () => {
      mocks.getAvailability.mockResolvedValue([
        {
          ...openDay()[0]!,
          start_time: '06:00:00',
          min_participants: 4,
          booked: 0,
          boarding_time: '05:45',
        },
      ])
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          daily_start_times: ['06:00'],
          name: 'River Tour',
          needs_pickup: false,
          hotel_offering: 'none',
          guide_languages: [],
        }),
      ])
      render(<App />)
      await pickProduct('River Tour')
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const day = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .find((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(day!)
      fireEvent.click(await screen.findByTestId('start-time-option'))
      fireEvent.click(screen.getByTestId('availability-picker-submit'))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      for (const [name, value] of [
        ['booker_first_name', 'Ada'],
        ['booker_last_name', 'Lovelace'],
        ['booker_email', 'ada@example.com'],
        ['booker_phone', '+34600000001'],
      ]) {
        fireEvent.change(document.querySelector(`input[name="${name}"]`)!, {
          target: { value },
        })
      }
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))
      await passAddressStep()
      expect(screen.getByTestId('departure-boarding').textContent).toBe('05:45')

      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await screen.findByTestId('confirmation-title')
      expect(screen.getByTestId('departure-boarding').textContent).toBe('05:45')
      expect(screen.getByTestId('departure-start').textContent).toBe('06:00')
      expect(screen.getByTestId('departure-minimum-notice')).toHaveTextContent(
        'River Tour runs with 4 or more guests.',
      )
    })

    // An operator that takes no online payment (Personal): the checkout has no
    // payment step, the price says who to pay, and a request held over the
    // operator's cap lands on "request received", not "confirmed".
    it('checks out without a payment step and shows a held request as received', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'sky-club',
        name: 'Sky Club',
        contact_email: 'hello@skyclub.example',
        expose_seats_to_customer: false,
        payment_methods: ['on_site'],
      })
      mocks.estimateBookingPrice.mockResolvedValue({
        line_items: [
          {
            product_id: 'svc',
            label: 'Any Tandem',
            qty: 1,
            units: 1,
            unit_price: '120.00',
            line_total: '120.00',
            paid_to: 'operator',
          },
        ],
        operator_total: '120.00',
        hotel_total: '0.00',
        grand_total: '120.00',
        currency: 'EUR',
        applied_rules: [],
        warnings: [],
        un_priceable: false,
      })
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'b-held',
        semantic_state: 'pending',
        held_over_cap: true,
        hold_expires_at: '2031-03-07T21:59:00Z',
        payment_mode: 'on_site',
        payment_methods: ['on_site'],
      })
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Any Tandem',
          needs_pickup: false,
          hotel_offering: 'none',
          guide_languages: [],
        }),
      ])
      render(<App />)
      await pickProduct('Any Tandem')
      await fillDateThenBooker()
      await passAddressStep()
      // The price names who to pay; there is no payment or card step.
      await waitFor(() =>
        expect(screen.getAllByTestId('price-sidebar-pay-directly').length).toBeGreaterThan(0),
      )
      expect(screen.getAllByTestId('price-sidebar-pay-directly')[0]).toHaveTextContent(
        'You pay Sky Club directly',
      )
      expect(screen.queryByText(/card number|pay now|payment details/i)).not.toBeInTheDocument()
      expect(screen.getAllByText('Your price').length).toBeGreaterThan(0)

      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      expect(await screen.findByTestId('confirmation-held')).toBeInTheDocument()
      expect(screen.getByTestId('confirmation-title')).toHaveTextContent('Request received')
      expect(screen.getByTestId('confirmation-held-deadline')).toHaveTextContent(
        'Sky Club will confirm your request by',
      )
      expect(screen.getByRole('link', { name: 'hello@skyclub.example' })).toBeInTheDocument()
      expect(screen.queryByText('Booking confirmed')).not.toBeInTheDocument()
    })

    // The pre-submit price line comes from the operator settings alone: the
    // booking has not been sent yet, so there is no create response to read.
    async function reachReviewWithPaymentMethods(
      paymentMethods: ('online' | 'bank_transfer' | 'on_site')[],
    ) {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'sky-club',
        name: 'Sky Club',
        expose_seats_to_customer: false,
        payment_methods: paymentMethods,
      })
      mocks.estimateBookingPrice.mockResolvedValue({
        line_items: [
          {
            product_id: 'svc',
            label: 'Any Tandem',
            qty: 1,
            units: 1,
            unit_price: '120.00',
            line_total: '120.00',
            paid_to: 'operator',
          },
        ],
        operator_total: '120.00',
        hotel_total: '0.00',
        grand_total: '120.00',
        currency: 'EUR',
        applied_rules: [],
        warnings: [],
        un_priceable: false,
      })
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Any Tandem',
          needs_pickup: false,
          hotel_offering: 'none',
          guide_languages: [],
        }),
      ])
      render(<App />)
      await pickProduct('Any Tandem')
      await fillDateThenBooker()
      await waitFor(() => expect(mocks.estimateBookingPrice).toHaveBeenCalled())
    }

    it('says "pay directly" before sending when the settings list on-site payment only', async () => {
      await reachReviewWithPaymentMethods(['on_site'])
      await waitFor(() =>
        expect(screen.getAllByTestId('price-sidebar-pay-directly').length).toBeGreaterThan(0),
      )
      expect(screen.getAllByTestId('price-sidebar-pay-directly')[0]).toHaveTextContent(
        "You pay Sky Club directly — there's no online payment.",
      )
      expect(mocks.submitBooking).not.toHaveBeenCalled()
    })

    it('shows no "pay directly" line when the settings list online payment too', async () => {
      await reachReviewWithPaymentMethods(['online', 'on_site'])
      await waitFor(() =>
        expect(screen.getAllByTestId('price-sidebar-amount-due').length).toBeGreaterThan(0),
      )
      expect(screen.queryAllByTestId('price-sidebar-pay-directly')).toHaveLength(0)
    })

    it('still runs the language step for a restricted product', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'German Trip',
          needs_pickup: false,
          hotel_offering: 'none',
          guide_languages: ['de', 'en'],
        }),
      ])
      render(<App />)
      await pickProduct('German Trip')
      await fillDateThenBooker()
      await waitFor(() =>
        expect(screen.getByTestId('participant-language-board')).toBeInTheDocument(),
      )
    })

    // landr-h0opd.3: ONE offered language = nothing to choose. The step is
    // skipped, but the API still validates participants[].language for a
    // restricted product, so every member is submitted with that language.
    it('skips the language step for a single-language product and auto-fills its language on submit', async () => {
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'German Only',
          needs_pickup: false,
          hotel_offering: 'none',
          guide_languages: ['de'],
        }),
      ])
      render(<App />)
      await pickProduct('German Only')
      await fillDateThenBooker()

      // Straight from details to review — no board, no language crumb.
      await passAddressStep()
      expect(screen.queryByTestId('participant-language-board')).not.toBeInTheDocument()
      expect(screen.queryByTestId('breadcrumb-assign-languages')).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const body = mocks.submitBooking.mock.calls[0][0] as Body
      expect(body.participants).toHaveLength(1)
      for (const p of body.participants) expect(p).toMatchObject({ language: 'de' })
    })

    const twoProducts = () => [
      makeProduct({
        product_id: 'svc-restricted',
        product_kind: 'service',
        service_time_shape: 'single_date',
        name: 'Restricted Flight',
        needs_pickup: false,
        hotel_offering: 'none',
        guide_languages: ['en', 'de'],
      }),
      makeProduct({
        product_id: 'svc-any',
        product_kind: 'service',
        service_time_shape: 'single_date',
        name: 'Any Flight',
        needs_pickup: false,
        hotel_offering: 'none',
        guide_languages: [],
      }),
    ]

    // Assign German on the restricted product, reach review, back out to the
    // catalog WITHOUT a full restart (the draft survives — landr-nmed), then
    // book the any-language product up to its review screen.
    async function assignThenSwitchToAny() {
      mocks.listProducts.mockResolvedValue(twoProducts())
      render(<App />)
      await pickProduct('Restricted Flight')
      await fillDateThenBooker()
      await waitFor(() =>
        expect(screen.getByTestId('participant-language-board')).toBeInTheDocument(),
      )
      // landr-jr30v: the first flag tap already assigns the whole party.
      fireEvent.click(screen.getByTestId('lang-add-de'))
      await waitFor(() =>
        expect(screen.getByTestId('language-step-submit')).toBeEnabled(),
      )
      fireEvent.click(screen.getByTestId('language-step-submit'))
      await passAddressStep()
      expect(
        screen.getByTestId('review-participant-language-0').textContent,
      ).toContain('German')

      await backToCatalogViaProductCrumb()
      await pickProduct('Any Flight')
      await fillDateThenBooker()
      await passAddressStep()
    }

    async function backToCatalogViaProductCrumb() {
      fireEvent.click(await screen.findByTestId('breadcrumb-product-detail'))
      await waitFor(() =>
        expect(screen.getByTestId('product-detail-step')).toBeInTheDocument(),
      )
      fireEvent.click(screen.getByTestId('step-back-button'))
    }

    it('sends no stale language after switching from a restricted to an any-language product', async () => {
      await assignThenSwitchToAny()
      expect(screen.queryByTestId('participant-language-board')).not.toBeInTheDocument()
      expect(screen.queryByTestId('review-participant-language-0')).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const body = mocks.submitBooking.mock.calls[0][0] as Body
      expect(body.participants[0]).not.toHaveProperty('language')
      expect(body).not.toHaveProperty('customer_languages')
    })

    it('drops the assignment, so returning to the restricted product asks again', async () => {
      await assignThenSwitchToAny()
      await backToCatalogViaProductCrumb()
      await pickProduct('Restricted Flight')
      await fillDateThenBooker()
      await waitFor(() =>
        expect(screen.getByTestId('participant-language-board')).toBeInTheDocument(),
      )
      expect(screen.getByTestId('language-step-submit')).toBeDisabled()
    })
  })

  // ── landr-r6e5x.4: per-participant guide language, end to end ──────────────
  //
  // The board lives inside the custom-form step but its output has to survive
  // TWO seams that nothing else in the widget exercises together: party-index →
  // stable-id on the way into the draft, and stable-id → party-index on the way
  // back out into the submit body. The component tests cover the board itself;
  // this one exists for the plumbing between them.
  describe('per-participant guide language (landr-r6e5x.4)', () => {
    function languageFlow() {
      return {
        steps: [
          {
            kind: 'custom_form',
            position: 0,
            form: {
              key: 'customer_declarations',
              version: 1,
              name: 'Before you fly',
              name_localized: null,
              fields: [
                // landr-9d82r.1: the form carries NO language field any more —
                // the Language step is the only language source.
                {
                  key: 'license_valid',
                  field_type: 'checkbox',
                  label: 'Licence valid',
                  label_localized: null,
                  help_text: null,
                  help_text_localized: null,
                  required: false,
                  position: 0,
                  options: [{ value: 'yes', label: 'Yes', label_localized: null }],
                  validation: null,
                  visibility_rule: null,
                },
              ],
            },
          },
        ],
      }
    }

    async function advanceToLanguageBoard(productExtra: Partial<Product> = {}) {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
      })
      mocks.getProductFlow.mockResolvedValue(languageFlow())
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Tandem Flight',
          needs_pickup: false,
          hotel_offering: 'none',
          // landr-p68d2: the offered set now lives on the PRODUCT — this
          // was the operator's offered_languages before landr-p68d2.1/.2.
          guide_languages: ['en', 'de', 'es'],
          ...productExtra,
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'b-1',
        semantic_state: 'pending',
      })

      render(<App />)

      await waitFor(() => screen.getByText('Tandem Flight'))
      fireEvent.click(screen.getByRole('button', { name: /^Tandem Flight/ }))
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))

      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const days = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(days[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))

      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      const setField = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      setField('booker_first_name', 'Ada')
      setField('booker_last_name', 'Lovelace')
      setField('booker_email', 'ada@example.com')
      setField('booker_phone', '+34600000001')
      fireEvent.click(screen.getByTestId('add-participant'))
      setField('participant_2_first_name', 'Grace')
      setField('participant_2_last_name', 'Hopper')
      setField('participant_2_phone', '+34600000002')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      await waitFor(() =>
        expect(screen.getByTestId('participant-language-board')).toBeInTheDocument(),
      )
    }

    const assignLanguage = (memberIndex: number, code: string) =>
      fireEvent.change(screen.getByTestId(`lang-assign-select-${memberIndex}`), {
        target: { value: code },
      })

    it('carries the board assignment into the submit body as each participant language', async () => {
      await advanceToLanguageBoard()

      // The board offers the OPERATOR's list, including a language the form
      // def has never heard of.
      expect(screen.getByTestId('lang-add-es')).toBeInTheDocument()
      // Nobody assigned yet → the step cannot be completed.
      expect(screen.getByTestId('language-step-submit')).toBeDisabled()

      assignLanguage(0, 'es')
      assignLanguage(1, 'de')
      await waitFor(() =>
        expect(screen.getByTestId('language-step-submit')).toBeEnabled(),
      )
      fireEvent.click(screen.getByTestId('language-step-submit'))

      // The operator's form has no language field (retired, landr-9d82r.1),
      // so the custom form step never asks languages a second time.
      await waitFor(() => expect(screen.getByTestId('cf-submit')).toBeEnabled())
      expect(screen.queryByTestId('cf-field-languages')).not.toBeInTheDocument()
      fireEvent.click(screen.getByTestId('cf-submit'))

      await passAddressStep()
      // The review names each person's language before anything is submitted.
      expect(
        screen.getByTestId('review-participant-language-0').textContent,
      ).toContain('Spanish')
      expect(
        screen.getByTestId('review-participant-language-1').textContent,
      ).toContain('German')

      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const body = mocks.submitBooking.mock.calls[0][0] as {
        participants: Array<Record<string, unknown>>
        customer_languages?: string[]
      }
      expect(body.participants[0]).toMatchObject({
        first_name: 'Ada',
        language: 'es',
      })
      expect(body.participants[1]).toMatchObject({
        first_name: 'Grace',
        language: 'de',
      })
      // Booking-level list derived from the same map, booker first.
      expect(body.customer_languages).toEqual(['es', 'de'])
    })

    it('asks the second guiding language per participant and submits the answers (landr-hdk4y.2)', async () => {
      // EN/DE preferred, mode "only when the main language is not preferred":
      // the Spanish guest is asked, the German one is not.
      await advanceToLanguageBoard({
        second_language_mode: 'not_preferred',
        preferred_guide_languages: ['en', 'de'],
        second_language_options: 'all',
      })
      assignLanguage(0, 'es')
      assignLanguage(1, 'de')
      expect(screen.getByTestId('second-language-asked-0')).toBeInTheDocument()
      expect(screen.queryByTestId('second-language-asked-1')).not.toBeInTheDocument()
      // Everyone placed, but Ada has not answered: Continue says why.
      expect(screen.getByTestId('language-step-submit')).toBeDisabled()
      fireEvent.click(screen.getByTestId('second-language-0-en'))
      fireEvent.click(screen.getByTestId('second-language-0-de'))
      await waitFor(() =>
        expect(screen.getByTestId('language-step-submit')).toBeEnabled(),
      )
      fireEvent.click(screen.getByTestId('language-step-submit'))

      await waitFor(() => expect(screen.getByTestId('cf-submit')).toBeEnabled())
      fireEvent.click(screen.getByTestId('cf-submit'))
      await passAddressStep()
      // Answered on the language step, so the review does not ask again.
      expect(screen.queryByTestId('second-language-questions')).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const body = mocks.submitBooking.mock.calls[0][0] as {
        accepted_languages_supported?: boolean
        participants: Array<Record<string, unknown>>
      }
      expect(body.accepted_languages_supported).toBe(true)
      expect(body.participants[0]).toMatchObject({
        language: 'es',
        accepted_languages: ['en', 'de'],
      })
      expect('accepted_languages' in body.participants[1]!).toBe(false)
    })

    it('runs the language step for a product with NO custom form at all', async () => {
      // THE REGRESSION THIS STEP EXISTS FOR. The API validates
      // participants[].language on every public submit, so a widget that only
      // collected languages inside a custom form dead-ended on a 422 for every
      // product without one — which is most of them (at review time kayak-demo
      // had none of 3, para42 6 of 13). No remote flow here at all.
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
      })
      mocks.getProductFlow.mockResolvedValue({ steps: null })
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Bare Flight',
          needs_pickup: false,
          hotel_offering: 'none',
          // landr-p68d2: the offered set now lives on the PRODUCT.
          guide_languages: ['en', 'de'],
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'b-2',
        semantic_state: 'pending',
      })

      render(<App />)
      await waitFor(() => screen.getByText('Bare Flight'))
      fireEvent.click(screen.getByRole('button', { name: /^Bare Flight/ }))
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const days = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(days[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      const setField = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      setField('booker_first_name', 'Ada')
      setField('booker_last_name', 'Lovelace')
      setField('booker_email', 'ada@example.com')
      setField('booker_phone', '+34600000001')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      // The language step still appears, with no custom form anywhere.
      await waitFor(() =>
        expect(
          screen.getByTestId('participant-language-board'),
        ).toBeInTheDocument(),
      )
      // landr-jr30v: this first tap already assigns the whole party.
      fireEvent.click(screen.getByTestId('lang-add-de'))
      await waitFor(() =>
        expect(screen.getByTestId('language-step-submit')).toBeEnabled(),
      )
      fireEvent.click(screen.getByTestId('language-step-submit'))

      // Straight to review — no custom-form step in this plan.
      await passAddressStep()
      expect(screen.queryByTestId('cf-submit')).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const body = mocks.submitBooking.mock.calls[0][0] as {
        participants: Array<Record<string, unknown>>
      }
      expect(body.participants[0]).toMatchObject({ language: 'de' })
    })

    it('asks the guest attributes once after the party step and submits them per participant', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
      })
      mocks.getProductFlow.mockResolvedValue({
        steps: null,
        guest_attributes: [
          { key: 'weight_kg', label: 'Weight', value_type: 'number', unit: 'kg' },
        ],
      })
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Weighed Flight',
          needs_pickup: false,
          hotel_offering: 'none',
          // Any language: no language step in between.
          guide_languages: [],
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'b-3',
        semantic_state: 'pending',
      })

      render(<App />)
      await waitFor(() => screen.getByText('Weighed Flight'))
      fireEvent.click(screen.getByRole('button', { name: /^Weighed Flight/ }))
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const days = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(days[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      const setField = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      setField('booker_first_name', 'Ada')
      setField('booker_last_name', 'Lovelace')
      setField('booker_email', 'ada@example.com')
      setField('booker_phone', '+34600000001')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      await waitFor(() =>
        expect(screen.getByTestId('guest-attributes-step')).toBeInTheDocument(),
      )
      expect(screen.getByTestId('guest-attrs-submit')).toBeEnabled()
      fireEvent.click(screen.getByTestId('guest-attrs-submit'))
      expect(mocks.submitBooking).not.toHaveBeenCalled()
      expect(screen.getByTestId('guest-attributes-step')).toBeInTheDocument()
      fireEvent.change(screen.getByTestId('guest-attr-0-weight_kg'), {
        target: { value: '70' },
      })
      fireEvent.click(screen.getByTestId('guest-attrs-submit'))

      await passAddressStep()
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const body = mocks.submitBooking.mock.calls[0][0] as {
        participants: Array<Record<string, unknown>>
      }
      expect(body.participants[0]).toMatchObject({
        guest_attributes: { weight_kg: 70 },
      })
    })

    it('skips the guest step when every attribute is deferred to before arrival (landr-zcb24.17)', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
      })
      mocks.getProductFlow.mockResolvedValue({
        steps: null,
        guest_attributes: [
          {
            key: 'weight_kg',
            label: 'Weight',
            value_type: 'number',
            unit: 'kg',
            required_now: false,
            deferred: true,
          },
        ],
      })
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Later Flight',
          needs_pickup: false,
          hotel_offering: 'none',
          guide_languages: [],
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.submitBooking.mockResolvedValue({ booking_id: 'b-4', semantic_state: 'pending' })

      render(<App />)
      await waitFor(() => screen.getByText('Later Flight'))
      fireEvent.click(screen.getByRole('button', { name: /^Later Flight/ }))
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))
      await waitFor(() => expect(screen.getByText(/Pick a date/i)).toBeInTheDocument())
      const days = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(days[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await waitFor(() => expect(screen.getByText(/your contact details/i)).toBeInTheDocument())
      const setField = (name: string, value: string) =>
        fireEvent.change(document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!, {
          target: { value },
        })
      setField('booker_first_name', 'Ada')
      setField('booker_last_name', 'Lovelace')
      setField('booker_email', 'ada@example.com')
      setField('booker_phone', '+34600000001')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      await passAddressStep()
      expect(screen.queryByTestId('guest-attributes-step')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const body = mocks.submitBooking.mock.calls[0][0] as {
        participants: Array<Record<string, unknown>>
      }
      expect(body.participants[0]).not.toHaveProperty('guest_attributes')
    })

    it('keeps the guest answers on Back and prefills the step again', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
      })
      mocks.getProductFlow.mockResolvedValue({
        steps: null,
        guest_attributes: [
          { key: 'age', label: 'Age', value_type: 'integer', unit: 'years' },
          { key: 'weight_kg', label: 'Weight', value_type: 'number', unit: 'kg' },
        ],
      })
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Back Flight',
          needs_pickup: false,
          hotel_offering: 'none',
          guide_languages: [],
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      render(<App />)
      await waitFor(() => screen.getByText('Back Flight'))
      fireEvent.click(screen.getByRole('button', { name: /^Back Flight/ }))
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const days = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(days[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      const setField = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      setField('booker_first_name', 'Ada')
      setField('booker_last_name', 'Lovelace')
      setField('booker_email', 'ada@example.com')
      setField('booker_phone', '+34600000001')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      await waitFor(() =>
        expect(screen.getByTestId('guest-attributes-step')).toBeInTheDocument(),
      )
      fireEvent.change(screen.getByTestId('guest-attr-0-age'), { target: { value: '34' } })
      fireEvent.change(screen.getByTestId('guest-attr-0-weight_kg'), { target: { value: '70' } })
      fireEvent.click(screen.getByTestId('guest-attrs-submit'))
      await passAddressStep()

      // Back to the party step and on again: the step comes back prefilled.
      fireEvent.click(screen.getByTestId('step-back-button'))
      await backPastAddressStep()
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))
      await waitFor(() =>
        expect(screen.getByTestId('guest-attributes-step')).toBeInTheDocument(),
      )
      expect((screen.getByTestId('guest-attr-0-age') as HTMLInputElement).value).toBe('34')
      expect((screen.getByTestId('guest-attr-0-weight_kg') as HTMLInputElement).value).toBe('70')
    })

    it('keeps each person their own language when a participant is removed after assigning', async () => {
      // The landr-uwvl failure mode, in language form: renumbering the party
      // must not hand Grace someone else's language.
      await advanceToLanguageBoard()
      assignLanguage(0, 'es')
      assignLanguage(1, 'de')
      await waitFor(() =>
        expect(screen.getByTestId('language-step-submit')).toBeEnabled(),
      )
      fireEvent.click(screen.getByTestId('language-step-submit'))
      await waitFor(() => expect(screen.getByTestId('cf-submit')).toBeEnabled())
      fireEvent.click(screen.getByTestId('cf-submit'))
      await passAddressStep()

      // Back to details, remove Ada's co-flyer, forward again.
      fireEvent.click(screen.getByTestId('breadcrumb-details'))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      fireEvent.click(screen.getByTestId('remove-participant-2'))
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      await waitFor(() =>
        expect(screen.getByTestId('participant-language-board')).toBeInTheDocument(),
      )
      // Ada keeps Spanish. Grace's German left with Grace, so the German
      // column is gone entirely — Ada did not inherit it by sliding indices.
      expect(
        (screen.getByTestId('lang-assign-select-0') as HTMLSelectElement).value,
      ).toBe('es')
      expect(screen.getByTestId('lang-column-es').textContent).toContain('Ada')
      expect(screen.queryByTestId('lang-column-de')).not.toBeInTheDocument()
      // A one-person party with everyone assigned can go straight on.
      expect(screen.queryByTestId('lang-assign-select-1')).not.toBeInTheDocument()
      expect(screen.getByTestId('language-step-submit')).toBeEnabled()
    })

    it('previews one adult plus a child companion as the party it submits', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
      })
      mocks.getProductFlow.mockResolvedValue({ steps: null })
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Companion Flight',
          needs_pickup: false,
          hotel_offering: 'none',
          // landr-p68d2: the offered set now lives on the PRODUCT.
          guide_languages: ['en'],
          occupancy_pricing: {
            included_adults: 1,
            extra_adult_per_night: '25.00',
            child_bands: [{ min_age: 3, max_age: 11, per_night: '12.00' }],
          },
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'b-3',
        semantic_state: 'pending',
      })

      render(<App />)
      await waitFor(() => screen.getByText('Companion Flight'))
      fireEvent.click(screen.getByRole('button', { name: /^Companion Flight/ }))
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const days = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(days[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      const setField = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      setField('booker_first_name', 'Ada')
      setField('booker_last_name', 'Lovelace')
      setField('booker_email', 'ada@example.com')
      setField('booker_phone', '+34600000001')
      fireEvent.click(screen.getByTestId('add-companion'))
      setField('companion_1_first_name', 'Kay')
      setField('companion_1_last_name', 'Jones')
      setField('companion_1_email', 'kay@example.com')
      fireEvent.change(screen.getByTestId('guest-age-band-companion-0'), {
        target: { value: 'c:9' },
      })

      const party = [
        { id: 'g1', attributes: { age: 18 } },
        { id: 'g2', attributes: { age: 9 } },
      ]
      const lastBody = () => mocks.estimateBookingPrice.mock.lastCall![2]
      // Still on the guest step: nothing confirmed yet.
      await waitFor(() => expect(lastBody().guests).toEqual(party))
      expect(lastBody().participants_count).toBe(1)
      // The API caps child_ages at participants_count - 1: never add companions.
      expect(lastBody().child_ages).toBeUndefined()

      fireEvent.click(screen.getByRole('button', { name: /continue/i }))
      await passAddressStep()
      await waitFor(() => screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() => expect(lastBody().guests).toEqual(party))
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const sent = mocks.submitBooking.mock.calls[0][0] as {
        participants: unknown[]
        companions: Array<Record<string, unknown>>
      }
      expect(sent.participants).toHaveLength(1)
      expect(sent.companions[0]).toMatchObject({
        occupant_age_band: 'child',
        occupant_age: 9,
      })
    })

    it('previews a booker in a higher age band as submitted, also after Back', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
      })
      mocks.getProductFlow.mockResolvedValue({
        steps: null,
        age_needed: true,
        age_bands: [
          { key: 'adult', min_age: 18, max_age: 64, label_localized: { en: 'Adult 18-64' } },
          { key: 'age_65_plus', min_age: 65, max_age: null, label_localized: { en: 'Senior 65+' } },
          { key: 'child', min_age: 0, max_age: 17, label_localized: { en: 'Child' } },
        ],
      })
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Companion Flight',
          needs_pickup: false,
          hotel_offering: 'none',
          // landr-p68d2: the offered set now lives on the PRODUCT.
          guide_languages: ['en'],
          occupancy_pricing: {
            included_adults: 1,
            extra_adult_per_night: '25.00',
            child_bands: [{ min_age: 3, max_age: 11, per_night: '12.00' }],
          },
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'b-3',
        semantic_state: 'pending',
      })

      render(<App />)
      await waitFor(() => screen.getByText('Companion Flight'))
      fireEvent.click(screen.getByRole('button', { name: /^Companion Flight/ }))
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const days = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(days[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      const setField = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      setField('booker_first_name', 'Ada')
      setField('booker_last_name', 'Lovelace')
      setField('booker_email', 'ada@example.com')
      setField('booker_phone', '+34600000001')
      const pickBookerBand = (value: string) =>
        fireEvent.change(screen.getByTestId('guest-age-band-booker'), { target: { value } })
      const lastGuests = () => mocks.estimateBookingPrice.mock.lastCall![2].guests
      const senior = { id: 'g1', attributes: { age: 65 } }
      const toReview = async () => {
        fireEvent.click(screen.getByRole('button', { name: /continue/i }))
        await passAddressStep()
        await waitFor(() => screen.getByRole('button', { name: /Confirm booking/i }))
      }

      // Alone, still on the guest step.
      pickBookerBand('a:age_65_plus')
      await waitFor(() => expect(lastGuests()).toEqual([senior]))

      await toReview()
      await waitFor(() => expect(lastGuests()).toEqual([senior]))

      // Back: an edit must not override the stored band, and a new one counts.
      fireEvent.click(screen.getByTestId('breadcrumb-details'))
      await waitFor(() => screen.getByTestId('guest-age-band-booker'))
      setField('booker_first_name', 'Augusta')
      await waitFor(() => expect(lastGuests()).toEqual([senior]))
      pickBookerBand('a:adult')
      await waitFor(() =>
        expect(lastGuests()).toEqual([{ id: 'g1', attributes: { age: 18 } }]),
      )
      pickBookerBand('a:age_65_plus')
      await waitFor(() => expect(lastGuests()).toEqual([senior]))

      await toReview()
      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const sent = mocks.submitBooking.mock.calls[0][0] as {
        participants: Array<Record<string, unknown>>
      }
      expect(sent.participants).toHaveLength(1)
      expect(sent.participants[0]).toMatchObject({ occupant_age: 65 })
    })

    // landr-9sjw5: narrows epic landr-r6e5x D3 — a non-guiding companion is
    // never briefed by the guide, so the board no longer asks them at all.
    it('never shows or requires a companion on the guide-language board', async () => {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
      })
      mocks.getProductFlow.mockResolvedValue({ steps: null })
      mocks.listProducts.mockResolvedValue([
        makeProduct({
          product_kind: 'service',
          service_time_shape: 'single_date',
          name: 'Companion Flight',
          needs_pickup: false,
          hotel_offering: 'none',
          // landr-p68d2: the offered set now lives on the PRODUCT.
          guide_languages: ['en', 'de'],
        }),
      ])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'b-3',
        semantic_state: 'pending',
      })

      render(<App />)
      await waitFor(() => screen.getByText('Companion Flight'))
      fireEvent.click(screen.getByRole('button', { name: /^Companion Flight/ }))
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const days = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(days[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      const setField = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      setField('booker_first_name', 'Ada')
      setField('booker_last_name', 'Lovelace')
      setField('booker_email', 'ada@example.com')
      setField('booker_phone', '+34600000001')
      // A non-guiding companion joins the trip but is never in the activity.
      fireEvent.click(screen.getByRole('button', { name: /add companion/i }))
      setField('companion_1_first_name', 'Kay')
      setField('companion_1_last_name', 'Jones')
      // landr-lu41h: hotel_offering 'none' → the guest pays for themselves
      // (separate_guiding), so a contact channel is required.
      setField('companion_1_email', 'kay@example.com')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))

      await waitFor(() =>
        expect(
          screen.getByTestId('participant-language-board'),
        ).toBeInTheDocument(),
      )
      // Only the booker (the one participant) is on the board — Kay the
      // companion never appears as a chip, unassigned or otherwise.
      expect(screen.getByTestId('lang-chip-0')).toBeInTheDocument()
      expect(screen.queryByTestId('lang-chip-1')).not.toBeInTheDocument()
      expect(screen.queryByText('Kay')).not.toBeInTheDocument()

      // landr-jr30v: this first tap already assigns the whole party (here,
      // just the one guiding participant — Kay the companion isn't on the
      // board at all).
      fireEvent.click(screen.getByTestId('lang-add-de'))
      await waitFor(() =>
        expect(screen.getByTestId('language-step-submit')).toBeEnabled(),
      )
      fireEvent.click(screen.getByTestId('language-step-submit'))

      await passAddressStep()
      // The review shows nothing for Kay's language — there is none.
      expect(
        screen.queryByTestId('review-companion-language-0'),
      ).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      const body = mocks.submitBooking.mock.calls[0][0] as {
        participants: Array<Record<string, unknown>>
        companions: Array<Record<string, unknown>>
      }
      expect(body.participants[0]).toMatchObject({
        first_name: 'Ada',
        language: 'de',
      })
      expect(body.companions[0]).toMatchObject({ first_name: 'Kay' })
      expect(body.companions[0]!.language).toBeUndefined()
    })
  })

  // ── landr-p68d2.2: per-PRODUCT guide languages ─────────────────────────────
  //
  // Epic decision D1 moves the offered set from the operator to the product:
  // two products from the same operator can now offer different language
  // sets (a one-language trip vs. a four-language guided day). These tests
  // exercise offeredLanguagesForProduct's precedence end to end through the
  // language board: product.guide_languages, else the platform default.
  // landr-p68d2.1 confirmed public_get_operator_settings already strips
  // offered_languages from the response (D5), so — unlike the three-tier
  // fallback this PR shipped with before .1 merged — the operator setting
  // is NOT consulted at all any more; see offeredLanguagesForProduct's doc
  // in App.tsx and OperatorSettings.offered_languages's doc in types.ts.
  describe('per-product guide languages (landr-p68d2.2)', () => {
    async function advanceToLanguageBoardWithProduct(
      product: Product,
      // landr-h0opd.3: a single-language product skips the board and lands
      // straight on the review screen.
      landOn: 'board' | 'review' = 'board',
    ) {
      const today = new Date()
      today.setHours(12, 0, 0, 0)
      mocks.getProductFlow.mockResolvedValue({ steps: null })
      mocks.listProducts.mockResolvedValue([product])
      mocks.getAvailability.mockResolvedValue([
        {
          availability_id: 'a-1',
          date: today.toISOString().slice(0, 10),
          start_time: null,
          end_time: null,
          capacity: 10,
          capacity_reserved: 0,
          available_seats: 10,
          status: 'open',
        },
      ])
      render(<App />)
      await waitFor(() => screen.getByText(product.name))
      fireEvent.click(screen.getByRole('button', { name: new RegExp('^' + product.name) }))
      fireEvent.click(await screen.findByTestId('product-detail-book-cta'))
      await waitFor(() =>
        expect(screen.getByText(/Pick a date/i)).toBeInTheDocument(),
      )
      const days = screen
        .getAllByRole('gridcell')
        .map((cell) => cell.querySelector('button'))
        .filter((b): b is HTMLButtonElement => !!b && !b.disabled)
      fireEvent.click(days[0]!)
      fireEvent.click(await screen.findByRole('button', { name: /continue/i }))
      await waitFor(() =>
        expect(screen.getByText(/your contact details/i)).toBeInTheDocument(),
      )
      const setField = (name: string, value: string) =>
        fireEvent.change(
          document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!,
          { target: { value } },
        )
      setField('booker_first_name', 'Ada')
      setField('booker_last_name', 'Lovelace')
      setField('booker_email', 'ada@example.com')
      setField('booker_phone', '+34600000001')
      fireEvent.click(screen.getByTestId('add-participant'))
      setField('participant_2_first_name', 'Grace')
      setField('participant_2_last_name', 'Hopper')
      setField('participant_2_phone', '+34600000002')
      fireEvent.click(screen.getByRole('button', { name: /continue/i }))
      if (landOn === 'review') {
        await passAddressStep()
        return
      }
      await waitFor(() =>
        expect(
          screen.getByTestId('participant-language-board'),
        ).toBeInTheDocument(),
      )
    }

    it("uses the selected product's guide_languages, ignoring any (dead) operator setting", async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
        // A real API never sends this any more (public_get_operator_settings
        // strips it, D5) — set it anyway to prove the widget genuinely
        // never reads it, not merely that a real response lacks it.
        offered_languages: ['en', 'de', 'es'],
      })
      mocks.submitBooking.mockResolvedValue({
        booking_id: 'b-it',
        semantic_state: 'pending',
      })
      await advanceToLanguageBoardWithProduct(
        makeProduct({
          name: 'Denmark Paragliding Trip',
          product_kind: 'service',
          service_time_shape: 'single_date',
          hotel_offering: 'none',
          guide_languages: ['it'],
        }),
        'review',
      )
      // landr-h0opd.3: one offered language → no board at all (nothing to
      // choose), and the operator setting never surfaces.
      expect(screen.queryByTestId('participant-language-board')).not.toBeInTheDocument()
      expect(screen.queryByTestId('breadcrumb-assign-languages')).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /Confirm booking/i }))
      await waitFor(() => expect(mocks.submitBooking).toHaveBeenCalled())
      // Every party member is auto-filled with the product's one language —
      // the API validates participants[].language on every submit.
      const body = mocks.submitBooking.mock.calls[0][0] as {
        participants: Array<Record<string, unknown>>
      }
      expect(body.participants).toHaveLength(2)
      for (const p of body.participants) expect(p).toMatchObject({ language: 'it' })
    })

    it('shows all four columns for a four-language product', async () => {
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
      })
      await advanceToLanguageBoardWithProduct(
        makeProduct({
          name: 'Guided Paragliding Day',
          product_kind: 'service',
          service_time_shape: 'single_date',
          hotel_offering: 'none',
          guide_languages: ['en', 'de', 'es', 'fr'],
        }),
      )
      for (const code of ['en', 'de', 'es', 'fr']) {
        expect(screen.getByTestId(`lang-add-${code}`)).toBeInTheDocument()
      }
      // Nobody assigned yet across 4 real choices — unlike the one-language
      // case above, there is no free seed.
      expect(screen.getByTestId('language-step-submit')).toBeDisabled()
    })

    it('falls back to the platform default when the product predates guide_languages', async () => {
      // landr-p68d2.1 confirmed the operator setting is never sent any more
      // either (D5) — so a product missing guide_languages (an API deploy
      // that predates .1) has NOTHING to fall back to except the platform
      // default. The widget must still render a working, submittable board
      // rather than an empty one.
      mocks.getOperatorSettings.mockResolvedValue({
        slug: 'para42',
        expose_seats_to_customer: false,
      })
      await advanceToLanguageBoardWithProduct(
        makeProduct({
          name: 'Legacy Flight',
          product_kind: 'service',
          service_time_shape: 'single_date',
          hotel_offering: 'none',
          // No guide_languages at all.
        }),
      )
      for (const code of DEFAULT_OFFERED_LANGUAGES) {
        expect(screen.getByTestId(`lang-add-${code}`)).toBeInTheDocument()
      }
    })
  })

  // landr-nd4ar follow-up: the App-level wiring that derives the party size
  // for the product list (knownPartySize) and the detail step
  // (draftSeatsNeeded) from the booking draft.
  describe('party-size wiring (knownPartySize / draftSeatsNeeded)', () => {
    const stay = (overrides: Partial<Product> = {}) =>
      makeProduct({
        product_id: 'st-2',
        slug: 'studio',
        name: 'Studio',
        product_kind: 'stay',
        capacity_per_unit: 2,
        ...overrides,
      })

    function seedProgress(step: unknown, bookingDraft: unknown) {
      window.sessionStorage.setItem(
        BOOKING_PROGRESS_STORAGE_KEY,
        JSON.stringify({ step, bookingDraft, token: MOCK_TOKEN }),
      )
    }

    it('dims the 2-guest stay in the list once the party step answered 3', async () => {
      mocks.listProducts.mockResolvedValue([
        stay(),
        stay({ product_id: 'st-5', slug: 'family', name: 'Family', capacity_per_unit: 5 }),
      ])
      // pick-product is not a restorable step: restore the detail step with the
      // answered party in the draft, then go Back to the list (draft kept).
      seedProgress({ name: 'product-detail', product: stay() }, { partySize: 3 })
      render(<App />)
      fireEvent.click(await screen.findByTestId('step-back-button'))
      const cardOf = (b: HTMLElement) => b.closest('[data-testid^="product-"]')
      expect(
        cardOf(await screen.findByRole('button', { name: 'Studio' })),
      ).toHaveClass('opacity-60')
      expect(screen.getAllByTestId('too-small-hint')).toHaveLength(1)
      expect(cardOf(screen.getByRole('button', { name: 'Family' }))).not.toHaveClass('opacity-60')
    })

    it('dims nothing while no party is known yet', async () => {
      mocks.listProducts.mockResolvedValue([
        stay(),
        stay({ product_id: 'st-5', slug: 'family', name: 'Family', capacity_per_unit: 5 }),
      ])
      render(<App />)
      await screen.findByText('Studio')
      expect(screen.queryByTestId('too-small-hint')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: /^Studio/ })).not.toHaveClass('opacity-60')
    })

    it('shows the too-small hint on the detail step of a 2-guest stay for a party of 3', async () => {
      const studio = stay()
      mocks.listProducts.mockResolvedValue([studio])
      seedProgress({ name: 'product-detail', product: studio }, { partySize: 3 })
      render(<App />)
      expect(await screen.findByTestId('product-detail-too-small')).toHaveTextContent(
        'too small for 3',
      )
    })
  })
})
