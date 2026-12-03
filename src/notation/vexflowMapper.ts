import {
  createLanes,
  effectiveGrouping,
  laneTimeline,
  type Lane,
  type TimelineEntry,
} from './engravingPlan'
import {
  Beam,
  Dot,
  Formatter,
  Fraction,
  Renderer,
  Stave,
  StaveNote,
  Stem,
  SVGContext,
  Tuplet,
  Voice as VexVoice,
  type RenderContext,
} from 'vexflow/bravura'
import {
  PPQ,
  ticksPerBar,
  type Exercise,
  type NoteEvent,
  type TimeSignature,
  type Voice,
} from '@/model'
import type {
  LayoutBox,
  NotationLayout,
  NotationRenderOptions,
  NoteLayout,
} from './types'

const SCORE_HEIGHT = 216
const HORIZONTAL_PADDING = 20
const BAR_WIDTH = 500
const STAVE_Y = 64
const CONTENT_CROP_MARGIN = 12
const ENGRAVING_STYLE = {
  fillStyle: 'currentColor',
  strokeStyle: 'currentColor',
}

const DRUM_KEYS: Record<Voice, string> = {
  kick: 'f/4',
  snare: 'c/5',
  hihat: 'g/5/x',
}

interface RenderedEntry {
  entry: TimelineEntry
  note: StaveNote
}

interface EventNoteReference {
  event: NoteEvent
  keyIndex: number
  note: StaveNote
}

function beamGroups(timeSignature: TimeSignature): Fraction[] {
  return effectiveGrouping(timeSignature).map(
    (group) => new Fraction(group, timeSignature.beatValue),
  )
}

function createStaveNote(
  entry: TimelineEntry & { writtenDuration: string; printDot: boolean },
  restLine: number,
  stemDirection: number,
): StaveNote {
  const duration = entry.writtenDuration
  const isRest = entry.events.length === 0
  const note = new StaveNote({
    keys: isRest
      ? ['b/4']
      : entry.events.map((event) => DRUM_KEYS[event.voice]),
    duration: `${duration}${isRest ? 'r' : ''}`,
    durationOverride: entry.spacingTicks
      ? new Fraction(entry.spacingTicks, PPQ * 4)
      : undefined,
    clef: 'percussion',
    stemDirection,
  }).setStyle(ENGRAVING_STYLE)

  if (entry.printDot) Dot.buildAndAttach([note], { all: true })
  if (isRest) note.setKeyLine(0, restLine)
  return note
}

function noteHeadBox(note: StaveNote, keyIndex: number): LayoutBox {
  const noteHead = note.noteHeads[keyIndex]
  const box = noteHead.getBoundingBox()
  const width = box.getW() || noteHead.getWidth() || 12
  const height = box.getH() || 12
  const x = Number.isFinite(box.getX()) ? box.getX() : noteHead.getAbsoluteX()
  const yFromNote = note.getYs()[keyIndex] ?? 0
  const y = Number.isFinite(box.getY()) ? box.getY() : yFromNote - height / 2

  return { x, y, width, height }
}

function noteContentBox(note: StaveNote): LayoutBox {
  const noteBox = note.getBoundingBox()
  const stemExtents = note.hasStem() ? note.getStemExtents() : undefined
  const left = noteBox.getX()
  const top = Math.min(
    noteBox.getY(),
    stemExtents?.topY ?? Number.POSITIVE_INFINITY,
    stemExtents?.baseY ?? Number.POSITIVE_INFINITY,
  )
  const right = noteBox.getX() + noteBox.getW()
  const bottom = Math.max(
    noteBox.getY() + noteBox.getH(),
    stemExtents?.topY ?? Number.NEGATIVE_INFINITY,
    stemExtents?.baseY ?? Number.NEGATIVE_INFINITY,
  )

  return { x: left, y: top, width: right - left, height: bottom - top }
}

function renderBar(
  context: RenderContext,
  exercise: Exercise,
  lanes: readonly Lane[],
  barIndex: number,
  stave: Stave,
  guideKey: boolean,
) {
  const references: EventNoteReference[] = []
  const rests: RenderedEntry[] = []
  const voices: VexVoice[] = []
  const allBeams: Beam[] = []
  const allTuplets: Tuplet[] = []

  for (const lane of lanes) {
    const stemDirection = lane.stemDirection === 'up' ? Stem.UP : Stem.DOWN
    const timeline = laneTimeline(exercise, lane, barIndex, guideKey)
    const rendered: RenderedEntry[] = timeline.map((entry) => ({
      entry,
      note: createStaveNote(entry, lane.restLine, stemDirection),
    }))
    for (const { entry, note } of rendered) {
      if (!entry.events.length) rests.push({ entry, note })
      entry.events.forEach((event, keyIndex) => {
        references.push({ event, keyIndex, note })
      })
    }

    const tupletEntries = new Map<
      NonNullable<TimelineEntry['tuplet']>,
      RenderedEntry[]
    >()
    for (const renderedEntry of rendered) {
      const tuplet = renderedEntry.entry.tuplet
      if (!tuplet) continue
      const group = tupletEntries.get(tuplet) ?? []
      group.push(renderedEntry)
      tupletEntries.set(tuplet, group)
    }

    for (const [spec, group] of tupletEntries) {
      allTuplets.push(
        new Tuplet(
          group.map(({ note }) => note),
          {
            numNotes: spec.num,
            notesOccupied: spec.den,
            location:
              stemDirection === Stem.DOWN
                ? Tuplet.LOCATION_BOTTOM
                : Tuplet.LOCATION_TOP,
            bracketed: group.some(({ entry }) => entry.events.length === 0),
          },
        ).setStyle(ENGRAVING_STYLE),
      )
    }

    const voice = new VexVoice({
      numBeats: exercise.timeSignature.beats,
      beatValue: exercise.timeSignature.beatValue,
    }).addTickables(rendered.map(({ note }) => note))

    allBeams.push(
      ...Beam.generateBeams(
        rendered.map(({ note }) => note),
        {
          groups: beamGroups(exercise.timeSignature),
          stemDirection,
          maintainStemDirections: true,
          beamRests: false,
        },
      ).map((beam) => beam.setStyle(ENGRAVING_STYLE)),
    )
    voices.push(voice)
  }

  new Formatter()
    .joinVoices(voices)
    .formatToStave(voices, stave, { context, alignRests: false })
  voices.forEach((voice) => voice.draw(context, stave))
  allBeams.forEach((beam) => beam.setContext(context).draw())
  const ornaments =
    allTuplets.length && context instanceof SVGContext
      ? context.openGroup('bar-tuplets')
      : undefined
  allTuplets.forEach((tuplet) => tuplet.setContext(context).draw())
  if (ornaments) context.closeGroup()
  const ornamentBoxes = [
    ...(ornaments?.querySelectorAll<SVGGraphicsElement>(
      'text, rect:not([opacity="0"])',
    ) ?? []),
  ].flatMap((element) => (element.getBBox ? [element.getBBox()] : []))
  const restLayouts = rests.map(({ entry, note }) => {
    const box = noteHeadBox(note, 0)
    return {
      tick: barIndex * ticksPerBar(exercise.timeSignature) + entry.tick,
      x: box.x + box.width / 2,
    }
  })
  return { references, ornamentBoxes, restLayouts }
}

/**
 * Renders an exercise into an SVG container and returns renderer-agnostic
 * coordinates for the dynamic overlay.
 */
export function renderExerciseNotation(
  container: HTMLDivElement,
  exercise: Exercise,
  barsPerLine = exercise.bars,
  {
    guideKey = false,
    cropToContent = guideKey,
    showClef = !guideKey,
    showTimeSignature = !guideKey,
  }: NotationRenderOptions = {},
): NotationLayout {
  container.replaceChildren()

  const safeBarsPerLine = Math.max(
    1,
    Math.min(exercise.bars, Math.floor(barsPerLine)),
  )
  const rowCount = Math.ceil(exercise.bars / safeBarsPerLine)
  const width =
    Math.min(exercise.bars, safeBarsPerLine) * BAR_WIDTH +
    HORIZONTAL_PADDING * 2
  const height = rowCount * SCORE_HEIGHT
  const renderer = new Renderer(container, Renderer.Backends.SVG)
  renderer.resize(width, height)
  const context = renderer.getContext()
  context.setFillStyle('currentColor')
  context.setStrokeStyle('currentColor')

  if (context instanceof SVGContext) {
    context.setViewBox(0, 0, width, height)
    context.svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
    context.svg.setAttribute('aria-hidden', 'true')
    context.svg.setAttribute('fill', 'currentColor')
    context.svg.setAttribute('stroke', 'currentColor')
    context.svg.style.display = 'block'
    context.svg.style.width = '100%'
    context.svg.style.height = 'auto'
  }

  const lanes = createLanes(exercise, guideKey)
  const references: EventNoteReference[] = []
  const staves: Stave[] = []
  const restLayouts: NotationLayout['restLayouts'] = []
  const ornamentsByBar: DOMRect[][] = []

  for (let bar = 0; bar < exercise.bars; bar += 1) {
    const row = Math.floor(bar / safeBarsPerLine)
    const column = bar % safeBarsPerLine
    const stave = new Stave(
      HORIZONTAL_PADDING + column * BAR_WIDTH,
      STAVE_Y + row * SCORE_HEIGHT,
      BAR_WIDTH,
    )
    stave.setStyle(ENGRAVING_STYLE)
    stave.setDefaultLedgerLineStyle(ENGRAVING_STYLE)
    if (column === 0 && showClef) stave.addClef('percussion')
    if (column === 0 && showTimeSignature) {
      stave.addTimeSignature(
        `${exercise.timeSignature.beats}/${exercise.timeSignature.beatValue}`,
      )
    }
    stave.setContext(context).draw()
    staves.push(stave)
    const rendered = renderBar(context, exercise, lanes, bar, stave, guideKey)
    references.push(...rendered.references)
    restLayouts.push(...rendered.restLayouts)
    ornamentsByBar.push(rendered.ornamentBoxes)
  }

  const noteLayouts: NoteLayout[] = references
    .map(({ event, keyIndex, note }) => {
      const bbox = noteHeadBox(note, keyIndex)
      return {
        event,
        x: bbox.x + bbox.width / 2,
        y: bbox.y + bbox.height / 2,
        bbox,
      }
    })
    .toSorted(
      (left, right) =>
        left.event.tick - right.event.tick ||
        left.event.voice.localeCompare(right.event.voice),
    )

  const barBoundaries = [
    staves[0]?.getNoteStartX() ?? HORIZONTAL_PADDING,
    ...staves.slice(1).map((stave) => stave.getNoteStartX()),
    staves.at(-1)?.getNoteEndX() ?? width - HORIZONTAL_PADDING,
  ]
  const barTicks = ticksPerBar(exercise.timeSignature)
  const noteTicks = new Map(
    references.map(({ note, event }) => [note, event.tick]),
  )
  const noteContentBoxes = Array.from(noteTicks, ([note, tick]) => ({
    box: noteContentBox(note),
    tick,
  }))
  const barLayouts = staves.map((stave, index) => {
    const startTick = index * barTicks
    const endTick = (index + 1) * barTicks
    const staffTop = stave.getTopLineTopY()
    const barNotes = noteContentBoxes.filter(
      ({ tick }) => tick >= startTick && tick < endTick,
    )

    return {
      startTick,
      endTick,
      startX: stave.getNoteStartX(),
      endX: stave.getNoteEndX(),
      staffTop,
      staffBottom: stave.getBottomLineBottomY(),
      contentTop: Math.min(
        staffTop,
        ...barNotes.map(({ box }) => box.y),
        ...ornamentsByBar[index].map((box) => box.y),
      ),
      contentBottom: Math.max(
        stave.getBottomLineBottomY(),
        ...barNotes.map(({ box }) => box.y + box.height),
        ...ornamentsByBar[index].map((box) => box.y + box.height),
      ),
    }
  })
  let viewBox: LayoutBox = { x: 0, y: 0, width, height }
  if (cropToContent) {
    const contentTop = Math.min(
      ...barLayouts.map(({ contentTop: barContentTop }) => barContentTop),
    )
    const contentBottom = Math.max(
      ...barLayouts.map(({ contentBottom }) => contentBottom),
    )
    viewBox = {
      x: 0,
      y: contentTop - CONTENT_CROP_MARGIN,
      width,
      height: contentBottom - contentTop + CONTENT_CROP_MARGIN * 2,
    }
  }

  if (context instanceof SVGContext) {
    context.setViewBox(viewBox.x, viewBox.y, viewBox.width, viewBox.height)
  }

  return {
    width,
    height,
    viewBox,
    cropped: cropToContent,
    noteLayouts,
    restLayouts,
    barBoundaries,
    barLayouts,
    staffBounds: {
      top: staves[0]?.getTopLineTopY() ?? STAVE_Y,
      bottom: staves[0]?.getBottomLineBottomY() ?? STAVE_Y + 60,
    },
  }
}
