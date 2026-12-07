import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { RoomAssignment } from './RoomAssignment'
import type { RoomAssignmentMap, RoomUnit } from './accommodationCalc'

const UNITS: RoomUnit[] = [
  { roomProductId: 'double', unitIndex: 0, capacity: 2, roomName: 'Double Room' },
  { roomProductId: 'double', unitIndex: 1, capacity: 2, roomName: 'Double Room' },
]

const NAMES = ['Ada', 'Grace', 'Linus']

describe('RoomAssignment (landr-gb2f.2)', () => {
  it('renders unassigned chips for participants with no assignment', () => {
    render(
      <RoomAssignment
        units={UNITS}
        participantNames={NAMES}
        assignment={{}}
        onAssign={vi.fn()}
      />,
    )
    // 3 unassigned chips, tray count reflects it.
    expect(screen.getByTestId('unassigned-tray')).toHaveTextContent('Unassigned (3)')
    expect(screen.getByTestId('participant-chip-0')).toHaveTextContent('Ada')
    expect(screen.getByTestId('participant-chip-1')).toHaveTextContent('Grace')
    expect(screen.getByTestId('participant-chip-2')).toHaveTextContent('Linus')
  })

  it('renders one drop zone per unit with occupancy counts', () => {
    const assignment: RoomAssignmentMap = {
      0: { roomProductId: 'double', unitIndex: 0 },
    }
    render(
      <RoomAssignment
        units={UNITS}
        participantNames={NAMES}
        assignment={assignment}
        onAssign={vi.fn()}
      />,
    )
    expect(screen.getByTestId('room-unit-double::0')).toHaveTextContent('1/2')
    expect(screen.getByTestId('room-unit-double::1')).toHaveTextContent('0/2')
  })

  it('tap-to-place: selecting a chip then a target unit calls onAssign', () => {
    const onAssign = vi.fn()
    render(
      <RoomAssignment
        units={UNITS}
        participantNames={NAMES}
        assignment={{}}
        onAssign={onAssign}
      />,
    )
    // Tap the chip to select it.
    fireEvent.click(screen.getByTestId('participant-chip-1'))
    // "Place here" affordance appears on the units; click the first one.
    fireEvent.click(screen.getByTestId('assign-here-double::0'))
    expect(onAssign).toHaveBeenCalledWith(1, UNITS[0])
  })

  it('per-chip dropdown assigns a participant to a chosen unit', () => {
    const onAssign = vi.fn()
    render(
      <RoomAssignment
        units={UNITS}
        participantNames={NAMES}
        assignment={{}}
        onAssign={onAssign}
      />,
    )
    fireEvent.change(screen.getByTestId('tray-select-2'), {
      target: { value: 'double::1' },
    })
    expect(onAssign).toHaveBeenCalledWith(2, UNITS[1])
  })

  it('details dropdown can unassign (value "") an assigned participant', () => {
    const onAssign = vi.fn()
    const assignment: RoomAssignmentMap = {
      0: { roomProductId: 'double', unitIndex: 0 },
    }
    render(
      <RoomAssignment
        units={UNITS}
        participantNames={NAMES}
        assignment={assignment}
        onAssign={onAssign}
      />,
    )
    fireEvent.change(screen.getByTestId('assign-select-0'), {
      target: { value: '' },
    })
    expect(onAssign).toHaveBeenCalledWith(0, null)
  })

  it('tapping an assigned chip removes it (unassign)', () => {
    const onAssign = vi.fn()
    const assignment: RoomAssignmentMap = {
      0: { roomProductId: 'double', unitIndex: 0 },
    }
    render(
      <RoomAssignment
        units={UNITS}
        participantNames={NAMES}
        assignment={assignment}
        onAssign={onAssign}
      />,
    )
    // The chip inside the unit drop zone — tap removes from that unit.
    const unit = screen.getByTestId('room-unit-double::0')
    fireEvent.click(within(unit).getByText('Ada'))
    expect(onAssign).toHaveBeenCalledWith(0, null)
  })

  it('gives each chip a distinct accent colour (landr-rc4l)', () => {
    render(
      <RoomAssignment
        units={UNITS}
        participantNames={NAMES}
        assignment={{}}
        onAssign={vi.fn()}
      />,
    )
    const hues = [0, 1, 2].map((i) =>
      screen.getByTestId(`participant-chip-${i}`).getAttribute('data-hue'),
    )
    // Every chip carries a hue and no two adjacent chips share one — so the
    // tray is "a bit colourful" rather than a wall of identical pills.
    expect(hues.every((h) => h !== null && h !== '')).toBe(true)
    expect(new Set(hues).size).toBe(hues.length)
    // The colour is applied as an inline background tint, not just an attr.
    expect(screen.getByTestId('participant-chip-0').style.backgroundColor).not.toBe('')
  })

  it('falls back to "Guest N" labels when a name is blank', () => {
    render(
      <RoomAssignment
        units={UNITS}
        participantNames={['', '']}
        assignment={{}}
        onAssign={vi.fn()}
      />,
    )
    expect(screen.getByTestId('participant-chip-0')).toHaveTextContent('Guest 1')
    expect(screen.getByTestId('participant-chip-1')).toHaveTextContent('Guest 2')
  })
})

describe('RoomAssignment — adult/child age controls (landr-doam.1)', () => {
  const SINGLE_UNIT: RoomUnit[] = [
    { roomProductId: 'single', unitIndex: 0, capacity: 2, roomName: 'Single Room' },
  ]
  const ASSIGNED: RoomAssignmentMap = {
    0: { roomProductId: 'single', unitIndex: 0 },
    1: { roomProductId: 'single', unitIndex: 0 },
  }

  it('renders an Adult/Child selector for each assigned occupant', () => {
    render(
      <RoomAssignment
        units={SINGLE_UNIT}
        participantNames={['Ada', 'Grace']}
        assignment={ASSIGNED}
        onAssign={vi.fn()}
        ageMap={{}}
        onAgeBandChange={vi.fn()}
      />,
    )
    expect(screen.getByTestId('age-band-select-0')).toHaveValue('adult')
    expect(screen.getByTestId('age-band-select-1')).toHaveValue('adult')
    // No child-age inputs shown by default (all adult).
    expect(screen.queryByTestId('child-age-input-0')).toBeNull()
  })

  it('shows a child-age input when band is child', () => {
    render(
      <RoomAssignment
        units={SINGLE_UNIT}
        participantNames={['Ada', 'Grace']}
        assignment={ASSIGNED}
        onAssign={vi.fn()}
        ageMap={{ 0: { band: 'child', age: null } }}
        onAgeBandChange={vi.fn()}
      />,
    )
    expect(screen.getByTestId('age-band-select-0')).toHaveValue('child')
    expect(screen.getByTestId('child-age-input-0')).toBeInTheDocument()
    // Member 1 is still adult — no age input for them.
    expect(screen.queryByTestId('child-age-input-1')).toBeNull()
  })

  it('calls onAgeBandChange when the band select changes', () => {
    const onAgeBandChange = vi.fn()
    render(
      <RoomAssignment
        units={SINGLE_UNIT}
        participantNames={['Ada', 'Grace']}
        assignment={ASSIGNED}
        onAssign={vi.fn()}
        ageMap={{}}
        onAgeBandChange={onAgeBandChange}
      />,
    )
    fireEvent.change(screen.getByTestId('age-band-select-0'), {
      target: { value: 'child' },
    })
    expect(onAgeBandChange).toHaveBeenCalledWith(0, 'child', null)
  })

  it('does not show age controls for unassigned occupants', () => {
    render(
      <RoomAssignment
        units={SINGLE_UNIT}
        participantNames={['Ada', 'Grace', 'Linus']}
        assignment={ASSIGNED} // Linus (2) is unassigned
        onAssign={vi.fn()}
        ageMap={{}}
        onAgeBandChange={vi.fn()}
      />,
    )
    // Linus is in the unassigned tray — no age-band select for them.
    expect(screen.queryByTestId('age-band-select-2')).toBeNull()
  })
})

describe('RoomAssignment — breakfast as draggable chips (landr-z59y)', () => {
  // A double room (capacity 2) holding 2 people — the user's key example: it
  // can't be split, so breakfast is a chip dragged onto one of the two people.
  const DOUBLE: RoomUnit[] = [
    { roomProductId: 'double', unitIndex: 0, capacity: 2, roomName: 'Double Room' },
  ]
  const BOTH_IN_DOUBLE: RoomAssignmentMap = {
    0: { roomProductId: 'double', unitIndex: 0 },
    1: { roomProductId: 'double', unitIndex: 0 },
  }

  it('partial: double room + 1 breakfast + 2 people renders exactly ONE breakfast chip on the default holder', () => {
    render(
      <RoomAssignment
        units={DOUBLE}
        participantNames={['Ada', 'Grace']}
        assignment={BOTH_IN_DOUBLE}
        onAssign={vi.fn()}
        roomExtras={{ double: { 'bf-1': 1 } }}
        // Default placement: occupant 0 (Ada, lowest index) holds the chip.
        breakfastMap={{ 0: true }}
        onBreakfastAssign={vi.fn()}
      />,
    )
    // The room title shows the breakfast count.
    expect(screen.getByTestId('room-unit-title-double::0')).toHaveTextContent(
      '(1 breakfast)',
    )
    // Exactly one breakfast chip, on Ada (occupant 0).
    expect(screen.getByTestId('breakfast-chip-0')).toBeInTheDocument()
    expect(screen.queryByTestId('breakfast-chip-1')).toBeNull()
    // Grace (no chip) gets a "+ breakfast" tap-to-place affordance.
    expect(screen.getByTestId('give-breakfast-1')).toBeInTheDocument()
    // Ada (holds the chip) does not.
    expect(screen.queryByTestId('give-breakfast-0')).toBeNull()
  })

  it('partial: the "+ breakfast" tap on the other occupant fires onBreakfastAssign (chip reassignment path)', () => {
    const onBreakfastAssign = vi.fn()
    render(
      <RoomAssignment
        units={DOUBLE}
        participantNames={['Ada', 'Grace']}
        assignment={BOTH_IN_DOUBLE}
        onAssign={vi.fn()}
        roomExtras={{ double: { 'bf-1': 1 } }}
        breakfastMap={{ 0: true }}
        onBreakfastAssign={onBreakfastAssign}
      />,
    )
    fireEvent.click(screen.getByTestId('give-breakfast-1'))
    // Reassign the (single) breakfast chip to Grace (occupant 1).
    expect(onBreakfastAssign).toHaveBeenCalledWith(1)
  })

  it('all: double room + 2 breakfasts + 2 people shows "(2 breakfasts)", static chips, no reassignment UI', () => {
    render(
      <RoomAssignment
        units={DOUBLE}
        participantNames={['Ada', 'Grace']}
        assignment={BOTH_IN_DOUBLE}
        onAssign={vi.fn()}
        roomExtras={{ double: { 'bf-1': 2 } }}
        breakfastMap={{ 0: true, 1: true }}
        onBreakfastAssign={vi.fn()}
      />,
    )
    expect(screen.getByTestId('room-unit-title-double::0')).toHaveTextContent(
      '(2 breakfasts)',
    )
    // Both occupants show a (static) breakfast chip.
    const chip0 = screen.getByTestId('breakfast-chip-0')
    const chip1 = screen.getByTestId('breakfast-chip-1')
    expect(chip0).toHaveAttribute('data-breakfast-static', 'true')
    expect(chip1).toHaveAttribute('data-breakfast-static', 'true')
    // No "+ breakfast" reassignment affordance — everyone already eats.
    expect(screen.queryByTestId('give-breakfast-0')).toBeNull()
    expect(screen.queryByTestId('give-breakfast-1')).toBeNull()
  })

  it('none: double room + 0 breakfast shows a plain "Double Room" with no breakfast UI', () => {
    render(
      <RoomAssignment
        units={DOUBLE}
        participantNames={['Ada', 'Grace']}
        assignment={BOTH_IN_DOUBLE}
        onAssign={vi.fn()}
        roomExtras={{}}
        breakfastMap={{}}
        onBreakfastAssign={vi.fn()}
      />,
    )
    const title = screen.getByTestId('room-unit-title-double::0')
    expect(title).not.toHaveTextContent('breakfast')
    expect(screen.queryByTestId('room-unit-breakfast-double::0')).toBeNull()
    expect(screen.queryByTestId('breakfast-chip-0')).toBeNull()
    expect(screen.queryByTestId('breakfast-chip-1')).toBeNull()
  })

  it('single room: 1 breakfast + 1 person reads "(with breakfast)" (all-mode, qty===occ===1)', () => {
    render(
      <RoomAssignment
        units={[
          { roomProductId: 'single', unitIndex: 0, capacity: 1, roomName: 'Single Room' },
        ]}
        participantNames={['Ada']}
        assignment={{ 0: { roomProductId: 'single', unitIndex: 0 } }}
        onAssign={vi.fn()}
        roomExtras={{ single: { 'bf-1': 1 } }}
        breakfastMap={{ 0: true }}
        onBreakfastAssign={vi.fn()}
      />,
    )
    expect(screen.getByTestId('room-unit-title-single::0')).toHaveTextContent(
      '(with breakfast)',
    )
  })

  it('no longer renders the per-occupant breakfast checkbox/toggle', () => {
    const { container } = render(
      <RoomAssignment
        units={DOUBLE}
        participantNames={['Ada', 'Grace']}
        assignment={BOTH_IN_DOUBLE}
        onAssign={vi.fn()}
        roomExtras={{ double: { 'bf-1': 1 } }}
        breakfastMap={{ 0: true }}
        onBreakfastAssign={vi.fn()}
      />,
    )
    // The old landr-a4fy toggle testids are gone.
    expect(screen.queryByTestId('breakfast-toggle-0')).toBeNull()
    expect(screen.queryByTestId('breakfast-toggle-1')).toBeNull()
    // And no breakfast checkbox input remains anywhere in the assignment UI.
    expect(container.querySelector('input[type="checkbox"]')).toBeNull()
  })

  it('labels two units of the SAME product independently from their own chip holders', () => {
    // Two Single Rooms (one product), 4 people, 2 breakfasts. Ada+Grace (unit 0)
    // hold the two chips → unit 0 reads "(2 breakfasts)", unit 1 reads nothing.
    const TWO_SINGLES: RoomUnit[] = [
      { roomProductId: 'single', unitIndex: 0, capacity: 2, roomName: 'Single Room' },
      { roomProductId: 'single', unitIndex: 1, capacity: 2, roomName: 'Single Room' },
    ]
    render(
      <RoomAssignment
        units={TWO_SINGLES}
        participantNames={['Ada', 'Grace', 'Linus', 'Mae']}
        assignment={{
          0: { roomProductId: 'single', unitIndex: 0 },
          1: { roomProductId: 'single', unitIndex: 0 },
          2: { roomProductId: 'single', unitIndex: 1 },
          3: { roomProductId: 'single', unitIndex: 1 },
        }}
        onAssign={vi.fn()}
        roomExtras={{ single: { 'bf-1': 2 } }}
        breakfastMap={{ 0: true, 1: true }}
        onBreakfastAssign={vi.fn()}
      />,
    )
    expect(screen.getByTestId('room-unit-title-single::0')).toHaveTextContent(
      '(2 breakfasts)',
    )
    // Unit 1 holds no chips → no breakfast label at all (not "(without breakfast)").
    expect(screen.queryByTestId('room-unit-breakfast-single::1')).toBeNull()
  })

  it('does not over-report the label when B > occ (label tracks real chip holders)', () => {
    // 1 occupant, qty 3 (B > occ). The occupant holds exactly one chip, so the
    // label reads "(with breakfast)", never "(3 breakfasts)".
    render(
      <RoomAssignment
        units={[
          { roomProductId: 'single', unitIndex: 0, capacity: 1, roomName: 'Single Room' },
        ]}
        participantNames={['Ada']}
        assignment={{ 0: { roomProductId: 'single', unitIndex: 0 } }}
        onAssign={vi.fn()}
        roomExtras={{ single: { 'bf-1': 3 } }}
        breakfastMap={{ 0: true }}
        onBreakfastAssign={vi.fn()}
      />,
    )
    const title = screen.getByTestId('room-unit-title-single::0')
    expect(title).toHaveTextContent('(with breakfast)')
    expect(title).not.toHaveTextContent('3 breakfasts')
  })

  it('a11y: the breakfast chip carries the holder name; no DnD a11y regression vs the checkbox', () => {
    render(
      <RoomAssignment
        units={DOUBLE}
        participantNames={['Ada', 'Grace']}
        assignment={BOTH_IN_DOUBLE}
        onAssign={vi.fn()}
        roomExtras={{ double: { 'bf-1': 1 } }}
        breakfastMap={{ 0: true }}
        onBreakfastAssign={vi.fn()}
      />,
    )
    // The draggable breakfast chip has an accessible name naming the holder.
    expect(screen.getByTestId('breakfast-chip-0')).toHaveAccessibleName(
      /Ada's breakfast/i,
    )
    // The "+ breakfast" affordance on the other occupant names the recipient.
    expect(screen.getByTestId('give-breakfast-1')).toHaveAccessibleName(
      /Give breakfast to Grace/i,
    )
  })
})

describe('RoomAssignment — guest separator (landr-w6wp)', () => {
  const DOUBLE: RoomUnit[] = [
    { roomProductId: 'double', unitIndex: 0, capacity: 2, roomName: 'Double Room' },
  ]

  it('multi-occupant unit: second guest section has the dashed-divider class', () => {
    const assignment: RoomAssignmentMap = {
      0: { roomProductId: 'double', unitIndex: 0 },
      1: { roomProductId: 'double', unitIndex: 0 },
    }
    render(
      <RoomAssignment
        units={DOUBLE}
        participantNames={['Ada', 'Grace']}
        assignment={assignment}
        onAssign={vi.fn()}
      />,
    )
    // Section for the first occupant (pos=0) should NOT have the divider class.
    const section0 = screen.getByTestId('occupant-section-0')
    expect(section0.className).not.toMatch(/border-t/)
    // Section for the second occupant (pos=1) MUST have the divider class.
    const section1 = screen.getByTestId('occupant-section-1')
    expect(section1.className).toMatch(/border-t/)
    expect(section1.className).toMatch(/border-dashed/)
  })

  it('single-occupant unit: the sole guest section has no separator class', () => {
    const SINGLE: RoomUnit[] = [
      { roomProductId: 'single', unitIndex: 0, capacity: 1, roomName: 'Single Room' },
    ]
    const assignment: RoomAssignmentMap = {
      0: { roomProductId: 'single', unitIndex: 0 },
    }
    render(
      <RoomAssignment
        units={SINGLE}
        participantNames={['Ada']}
        assignment={assignment}
        onAssign={vi.fn()}
      />,
    )
    // Only one occupant — no divider should be applied.
    const section0 = screen.getByTestId('occupant-section-0')
    expect(section0.className ?? '').not.toMatch(/border-t/)
  })

  describe('keyboard (landr-qhv5k.6)', () => {
    afterEach(() => vi.restoreAllMocks())

    // jsdom has no layout: give the droppables real, distinct rects so the
    // collision detector has something to measure.
    function stubLayout() {
      const rects: Record<string, [number, number, number, number]> = {
        'participant-chip-0': [0, 0, 100, 40],
        'unassigned-tray': [0, 0, 400, 60],
        'room-unit-double::0': [0, 100, 400, 100],
        'room-unit-double::1': [0, 300, 400, 100],
      }
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element,
      ) {
        const [x, y, width, height] = rects[this.getAttribute('data-testid') ?? ''] ?? [
          0, 0, 0, 0,
        ]
        return {
          x,
          y,
          width,
          height,
          top: y,
          left: x,
          right: x + width,
          bottom: y + height,
          toJSON: () => ({}),
        } as DOMRect
      })
    }

    it('Space-arrows-Space drops a person into a room (no pointer needed)', async () => {
      const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 20)))
      stubLayout()
      const onAssign = vi.fn()
      render(
        <RoomAssignment
          units={UNITS}
          participantNames={NAMES}
          assignment={{}}
          onAssign={onAssign}
        />,
      )
      const chip = screen.getByTestId('participant-chip-0')
      chip.focus()
      fireEvent.keyDown(chip, { code: 'Space', key: ' ' })
      await tick()
      // 25px per press: from y~20 down to the centre of the second room (~350).
      for (let i = 0; i < 13; i += 1) {
        fireEvent.keyDown(document, { code: 'ArrowDown', key: 'ArrowDown' })
        await tick()
      }
      fireEvent.keyDown(document, { code: 'Space', key: ' ' })
      await tick()
      expect(onAssign).toHaveBeenCalledWith(0, UNITS[1])
    })

    it('Enter selects the chip (tap-to-place) instead of starting a drag', () => {
      render(
        <RoomAssignment
          units={UNITS}
          participantNames={NAMES}
          assignment={{}}
          onAssign={vi.fn()}
        />,
      )
      const chip = screen.getByTestId('participant-chip-1')
      // fireEvent returns false when the handler called preventDefault — which
      // is what the drag activator does for the keys that START a drag.
      expect(fireEvent.keyDown(chip, { code: 'Enter', key: 'Enter' })).toBe(true)
      expect(fireEvent.keyDown(chip, { code: 'Space', key: ' ' })).toBe(false)
    })

    it('announces drags through the translated catalog and gives screen-reader instructions', () => {
      render(
        <RoomAssignment
          units={UNITS}
          participantNames={NAMES}
          assignment={{}}
          onAssign={vi.fn()}
        />,
      )
      const chip = screen.getByTestId('participant-chip-0')
      expect(chip.getAttribute('aria-describedby')).toBeTruthy()
      const instructions = document.getElementById(
        chip.getAttribute('aria-describedby') as string,
      )
      expect(instructions?.textContent).toMatch(/Space/)
    })
  })
})
