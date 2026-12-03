import {
  PPQ,
  ticksPerBar,
  ticksPerBeat,
  type Exercise,
  type NoteEvent,
  type TimeSignature,
  type Voice,
} from '@/model'
const DURATION_SPECS = [
  { ticks: PPQ * 4, vex: 'w' },
  { ticks: PPQ * 3, vex: 'hd' },
  { ticks: PPQ * 2, vex: 'h' },
  { ticks: (PPQ * 3) / 2, vex: 'qd' },
  { ticks: PPQ, vex: 'q' },
  { ticks: (PPQ * 3) / 4, vex: '8d' },
  { ticks: PPQ / 2, vex: '8' },
  { ticks: (PPQ * 3) / 8, vex: '16d' },
  { ticks: PPQ / 4, vex: '16' },
  { ticks: PPQ / 8, vex: '32' },
] as const

interface TupletSpec {
  source: NoteEvent
  start: number
  step: number
  num: number
  den: number
}

export interface TimelineEntry {
  tick: number
  duration: number
  events: NoteEvent[]
  writtenEvent?: NoteEvent
  durationSource?: NoteEvent
  tuplet?: TupletSpec
}

export interface Lane {
  id: string
  voices: Voice[]
  stemDirection: 'up' | 'down'
  restLine: number
  mergeToShortestDuration?: boolean
}

export class EngravingError extends RangeError {
  readonly event?: NoteEvent
  constructor(message: string, event?: NoteEvent) {
    super(message)
    this.event = event
  }
}

export function effectiveGrouping(timeSignature: TimeSignature): number[] {
  if (timeSignature.grouping?.length) return timeSignature.grouping

  if (
    timeSignature.beatValue === 8 &&
    timeSignature.beats > 3 &&
    timeSignature.beats % 3 === 0
  ) {
    return Array.from({ length: timeSignature.beats / 3 }, () => 3)
  }

  return Array.from({ length: timeSignature.beats }, () => 1)
}

function groupingBoundaries(timeSignature: TimeSignature): number[] {
  const beatTicks = ticksPerBeat(timeSignature)
  const boundaries = [0]
  let tick = 0

  for (const group of effectiveGrouping(timeSignature)) {
    tick += group * beatTicks
    boundaries.push(tick)
  }

  const barTicks = ticksPerBar(timeSignature)
  if (boundaries.at(-1) !== barTicks) boundaries.push(barTicks)
  return boundaries
}

export function createLanes(exercise: Exercise): Lane[] {
  const lanes: Lane[] = []
  const presentVoices = new Set(exercise.events.map((event) => event.voice))

  if (exercise.notationSystems === 1) {
    return presentVoices.size === 0
      ? []
      : [
          {
            id: 'single-system',
            voices: [...presentVoices],
            stemDirection: 'up',
            restLine: 3,
            mergeToShortestDuration: true,
          },
        ]
  }

  if (presentVoices.has('hihat') || presentVoices.has('snare')) {
    lanes.push({
      id: 'hands',
      voices: ['snare', 'hihat'],
      stemDirection: 'up',
      restLine: 4,
      mergeToShortestDuration: true,
    })
  }

  if (presentVoices.has('kick')) {
    lanes.push({
      id: 'kick',
      voices: ['kick'],
      stemDirection: 'down',
      restLine: 2,
    })
  }

  return lanes
}

function tupletSpecs(
  sourceEvents: Iterable<NoteEvent>,
  barStart: number,
  barTicks: number,
): TupletSpec[] {
  const specs = new Map<string, TupletSpec>()
  for (const event of sourceEvents) {
    if (!event.tuplet) continue
    const localTick = event.tick - barStart
    const span = event.duration * event.tuplet.num
    const start = Math.floor(localTick / span) * span
    if (start + span > barTicks)
      throw new EngravingError('A tuplet group extends beyond its bar', event)
    const spec = {
      source: event,
      start,
      step: event.duration,
      num: event.tuplet.num,
      den: event.tuplet.den,
    }
    specs.set(`${start}:${spec.step}:${spec.num}:${spec.den}`, spec)
  }

  return [...specs.values()].toSorted((left, right) => left.start - right.start)
}

function nextBoundaryAfter(
  boundaries: readonly number[],
  tick: number,
): number {
  return (
    boundaries.find((boundary) => boundary > tick) ?? boundaries.at(-1) ?? tick
  )
}

function appendRests(
  entries: TimelineEntry[],
  start: number,
  end: number,
  boundaries: readonly number[],
): void {
  let cursor = start

  while (cursor < end) {
    const structuralEnd = Math.min(end, nextBoundaryAfter(boundaries, cursor))
    const remaining = structuralEnd - cursor
    const candidate =
      DURATION_SPECS.find((duration) => duration.ticks <= remaining) ??
      DURATION_SPECS.at(-1)

    if (!candidate) throw new Error('No rest duration is available.')

    const duration = Math.min(candidate.ticks, remaining)
    entries.push({ tick: cursor, duration, events: [] })
    cursor += duration
  }
}

function buildTimeline(
  events: readonly NoteEvent[],
  barStart: number,
  barTicks: number,
  timeSignature: TimeSignature,
  mergeToShortestDuration = false,
): TimelineEntry[] {
  const localEvents = new Map<
    number,
    { events: NoteEvent[]; written: NoteEvent }
  >()
  for (const event of events) {
    const tick = event.tick - barStart
    const chord = localEvents.get(tick)
    if (!chord) {
      localEvents.set(tick, { events: [event], written: event })
    } else {
      chord.events.push(event)
      if (mergeToShortestDuration && event.duration < chord.written.duration)
        chord.written = event
    }
  }

  const tuplets = tupletSpecs(
    Array.from(localEvents.values(), (chord) => chord.written),
    barStart,
    barTicks,
  )
  const tupletsAtTick = new Map(tuplets.map((tuplet) => [tuplet.start, tuplet]))
  const boundaries = groupingBoundaries(timeSignature)
  const entries: TimelineEntry[] = []
  let cursor = 0

  while (cursor < barTicks) {
    const tuplet = tupletsAtTick.get(cursor)
    if (tuplet) {
      for (let index = 0; index < tuplet.num; index += 1) {
        const tick = cursor + index * tuplet.step
        entries.push({
          tick,
          duration: tuplet.step,
          events: localEvents.get(tick)?.events ?? [],
          writtenEvent: localEvents.get(tick)?.written,
          tuplet,
        })
      }
      cursor += tuplet.step * tuplet.num
      continue
    }

    const nextEvent = [...localEvents.keys()]
      .filter((tick) => tick > cursor)
      .toSorted((left, right) => left - right)[0]
    const nextTuplet = tuplets.find((candidate) => candidate.start > cursor)
    const nextPosition = Math.min(
      nextEvent ?? barTicks,
      nextTuplet?.start ?? barTicks,
    )
    const chord = localEvents.get(cursor)
    if (chord) {
      const writtenDuration = chord.written.duration
      const duration = mergeToShortestDuration
        ? Math.min(writtenDuration, nextPosition - cursor)
        : writtenDuration
      const durationSource =
        duration < writtenDuration
          ? (localEvents.get(nextPosition)?.written ?? nextTuplet?.source)
          : undefined
      entries.push({
        tick: cursor,
        duration,
        events: chord.events,
        writtenEvent: chord.written,
        durationSource,
      })
      cursor += duration
      continue
    }

    appendRests(entries, cursor, nextPosition, boundaries)
    cursor = nextPosition
  }

  return entries
}

export function laneTimeline(exercise: Exercise, lane: Lane, barIndex: number) {
  const barTicks = ticksPerBar(exercise.timeSignature)
  const barStart = barIndex * barTicks
  const laneEvents = exercise.events.filter(
    (event) =>
      lane.voices.includes(event.voice) &&
      event.tick >= barStart &&
      event.tick < barStart + barTicks,
  )
  const timeline = buildTimeline(
    laneEvents,
    barStart,
    barTicks,
    exercise.timeSignature,
    lane.mergeToShortestDuration,
  )
  return timeline.map((entry) => {
    const ratio = entry.tuplet
    const ticks = ratio
      ? (entry.duration * ratio.num) / ratio.den
      : entry.duration
    const spec = DURATION_SPECS.find((candidate) => candidate.ticks === ticks)
    if (!spec) {
      const tick = barStart + entry.tick
      if (entry.events.length)
        throw new EngravingError(
          `Unsupported notation duration: ${ticks} ticks`,
          entry.durationSource ?? entry.writtenEvent,
        )
      const ordered = laneEvents.toSorted((a, b) => a.tick - b.tick)
      throw new EngravingError(
        `Unsupported rest of ${ticks} ticks at tick ${tick}`,
        ordered.find((event) => event.tick > tick) ?? ordered.at(-1),
      )
    }
    return { ...entry, writtenDuration: spec.vex }
  })
}

export function assertEngravableGuide(exercise: Exercise): void {
  if (!exercise.events.length) {
    throw new RangeError('A notation key needs at least one event')
  }
  const renderedEvents = new Set<NoteEvent>()
  for (const lane of createLanes(exercise)) {
    const previousByVoice = new Map<
      Voice,
      { event: NoteEvent; endTick: number }
    >()
    for (const entry of laneTimeline(exercise, lane, 0)) {
      if (!entry.writtenEvent) continue
      const writtenDuration = entry.writtenEvent.duration
      for (const event of entry.events) {
        const previous = previousByVoice.get(event.voice)
        if (previous && event.tick < previous.endTick) {
          throw new EngravingError(
            `Overlapping written durations at tick ${previous.event.tick}`,
            previous.event,
          )
        }
        previousByVoice.set(event.voice, {
          event,
          endTick: event.tick + writtenDuration,
        })
        if (
          event.tuplet?.num !== entry.tuplet?.num ||
          event.tuplet?.den !== entry.tuplet?.den
        ) {
          throw new EngravingError(
            `Inconsistent tuplet at tick ${event.tick}`,
            event,
          )
        }
        renderedEvents.add(event)
      }
      if (entry.tuplet && entry.duration !== writtenDuration) {
        throw new EngravingError(
          `Overlapping written durations at tick ${entry.tick}`,
          entry.writtenEvent,
        )
      }
    }
  }
  if (renderedEvents.size !== exercise.events.length) {
    throw new EngravingError(
      'An event falls inside another note or tuplet group',
      exercise.events.find((event) => !renderedEvents.has(event)),
    )
  }
}
