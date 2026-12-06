import {
  closestCenter,
  pointerWithin,
  type CollisionDetection,
  type KeyboardSensorOptions,
} from '@dnd-kit/core'
import { browserLocale } from '@/lib/locale'
import { tr, type Bundle } from '@/lib/strings'

/**
 * `pointerWithin` alone returns nothing for a KEYBOARD drag (no pointer
 * coordinates), so Space-arrow-Space silently drops the item back where it
 * started. Try the pointer detector first (it resolves an item released inside
 * a container correctly) and fall back to `closestCenter` for the keyboard.
 */
export const pointerThenClosestCenter: CollisionDetection = (args) => {
  const byPointer = pointerWithin(args)
  return byPointer.length > 0 ? byPointer : closestCenter(args)
}

/**
 * dnd-kit's default keyboard sensor starts a drag on Space AND Enter and
 * swallows the keydown, so Enter could never reach the chip's click handler
 * (the tap-to-place path). Starting on Space only leaves Enter as a plain
 * button press that selects the chip, and "Place here" is then reachable by
 * keyboard. Enter still drops an active drag.
 */
export const keyboardCodes: NonNullable<KeyboardSensorOptions['keyboardCodes']> = {
  start: ['Space'],
  cancel: ['Escape'],
  end: ['Space', 'Enter'],
}

/** Fill `{placeholders}` in a translated template. */
export function dndText(key: keyof Bundle, vars: Record<string, string | number> = {}): string {
  let out: string = tr(key, browserLocale())
  // Single pass: String.replace treats $&, $' etc. in a replacement string as
  // special patterns, and a value containing a later `{placeholder}` would be
  // substituted again by the next iteration. A callback replacer does neither.
  out = out.replace(/\{(\w+)\}/g, (match, k: string) =>
    Object.hasOwn(vars, k) ? String(vars[k]) : match,
  )
  return out
}
