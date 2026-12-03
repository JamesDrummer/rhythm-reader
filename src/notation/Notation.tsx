import { useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { Overlay } from './Overlay'
import { buildPositionAnchors, interpolatePlayheadPosition } from './playhead'
import type {
  NotationCount,
  NotationLayout,
  NotationNoteLabel,
  NotationProps,
} from './types'
import { renderExerciseNotation } from './vexflowMapper'

const ANNOTATION_FONT = {
  fontFamily: 'Montserrat, sans-serif',
  fontSize: 12,
  fontWeight: 600,
} as const
const ANNOTATION_CROP_MARGIN = 8
const COUNT_STAFF_MARGIN = 8
const EMPTY_NOTE_LABELS: readonly NotationNoteLabel[] = []
const EMPTY_COUNTS: readonly NotationCount[] = []

function fullViewBox(layout: NotationLayout) {
  return (
    layout.viewBox ?? {
      x: 0,
      y: 0,
      width: layout.width,
      height: layout.height,
    }
  )
}

function positionedNoteLabels(
  exercise: NotationProps['exercise'],
  layout: NotationLayout,
  noteLabels: readonly NotationNoteLabel[],
) {
  return noteLabels.flatMap((noteLabel) => {
    const event = exercise.events[noteLabel.eventIndex]
    const noteLayout = layout.noteLayouts.find(
      (candidate) => candidate.event === event,
    )
    if (!noteLayout) return []

    const barLayout = layout.barLayouts.find(
      (bar, index) =>
        event.tick >= bar.startTick &&
        (event.tick < bar.endTick || index === layout.barLayouts.length - 1),
    )
    const staffBottom =
      barLayout?.contentBottom ??
      barLayout?.staffBottom ??
      layout.staffBounds.bottom

    return [
      {
        ...noteLabel,
        x: noteLayout.x,
        y: Math.max(
          staffBottom + 24,
          noteLayout.bbox.y + noteLayout.bbox.height + 18,
        ),
      },
    ]
  })
}

function positionedCounts(
  exercise: NotationProps['exercise'],
  layout: NotationLayout,
  counts: readonly NotationCount[],
) {
  if (counts.length === 0) return []
  const anchors = buildPositionAnchors(exercise, layout)
  return counts.flatMap((count) => {
    const position = interpolatePlayheadPosition(count.tick, anchors)
    if (!position) return []
    const staffTop = position.staffTop ?? layout.staffBounds.top
    const rowTop = Math.min(
      staffTop,
      ...layout.barLayouts
        .filter((bar) => bar.staffTop === staffTop)
        .map((bar) => bar.contentTop),
    )

    return [
      {
        ...count,
        x: position.x,
        y: rowTop - ANNOTATION_FONT.fontSize - COUNT_STAFF_MARGIN,
      },
    ]
  })
}

function labelledLayout(
  exercise: NotationProps['exercise'],
  layout: NotationLayout,
  noteLabels: readonly NotationNoteLabel[],
  counts: readonly NotationCount[],
  cropToContent: boolean,
) {
  const labels = positionedNoteLabels(exercise, layout, noteLabels)
  const countLabels = positionedCounts(exercise, layout, counts)
  const mappedViewBox = fullViewBox(layout)
  let left = mappedViewBox.x
  let right = left + mappedViewBox.width
  if (labels.length || countLabels.length) {
    const context = document.createElement('canvas').getContext('2d')
    if (context) {
      context.font = `${ANNOTATION_FONT.fontWeight} ${ANNOTATION_FONT.fontSize}px ${ANNOTATION_FONT.fontFamily}`
      const place = (
        annotations: { x: number; y: number; text: string }[],
        direction: 1 | -1,
      ) => {
        const placed: { left: number; right: number; y: number }[] = []
        const lineHeight = ANNOTATION_FONT.fontSize + 4
        for (const annotation of annotations) {
          const halfWidth = context.measureText(annotation.text).width / 2
          const start = annotation.x - halfWidth
          const end = annotation.x + halfWidth
          const overlaps = placed.filter(
            (box) => start < box.right + 2 && end > box.left - 2,
          )
          while (
            overlaps.some((box) => Math.abs(box.y - annotation.y) < lineHeight)
          ) {
            annotation.y += direction * lineHeight
          }
          placed.push({ left: start, right: end, y: annotation.y })
          left = Math.min(left, start - ANNOTATION_CROP_MARGIN)
          right = Math.max(right, end + ANNOTATION_CROP_MARGIN)
        }
      }
      place(labels, 1)
      place(countLabels, -1)
    }
  }
  const labelledBottom = labels.length
    ? Math.max(...labels.map(({ y }) => y + ANNOTATION_FONT.fontSize)) +
      ANNOTATION_CROP_MARGIN
    : mappedViewBox.y + mappedViewBox.height
  const labelledTop = countLabels.length
    ? Math.min(...countLabels.map(({ y }) => y)) - ANNOTATION_CROP_MARGIN
    : mappedViewBox.y
  const croppedTop = Math.min(mappedViewBox.y, labelledTop)
  const croppedBottom = Math.max(
    mappedViewBox.y + mappedViewBox.height,
    labelledBottom,
  )
  const viewBox = cropToContent
    ? {
        x: left,
        width: right - left,
        y: croppedTop,
        height: croppedBottom - croppedTop,
      }
    : mappedViewBox

  return { ...layout, viewBox, labels, countLabels }
}

export function Notation({
  exercise,
  clock,
  overlayRef,
  noteLabels = EMPTY_NOTE_LABELS,
  counts = EMPTY_COUNTS,
  cropToContent = false,
  showClef = true,
  showTimeSignature = true,
  className,
  label = `${exercise.title} drum notation`,
}: NotationProps) {
  const outputRef = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<ReturnType<
    typeof labelledLayout
  > | null>(null)
  const hasOverlay = clock !== undefined || overlayRef !== undefined

  useLayoutEffect(() => {
    if (!outputRef.current) return
    const output = outputRef.current
    const render = () => {
      const narrow = output.clientWidth > 0 && output.clientWidth < 480
      const nextLayout = renderExerciseNotation(
        output,
        exercise,
        narrow ? 1 : exercise.bars,
        { cropToContent, showClef, showTimeSignature },
      )
      const labelled = labelledLayout(
        exercise,
        nextLayout,
        noteLabels,
        counts,
        cropToContent,
      )
      const { viewBox } = labelled
      output
        .querySelector('svg')
        ?.setAttribute(
          'viewBox',
          `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`,
        )
      setLayout(labelled)
    }

    render()
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(render)
    observer?.observe(output)
    const fonts =
      counts.length || noteLabels.length ? document.fonts : undefined
    fonts?.addEventListener('loadingdone', render)
    return () => {
      observer?.disconnect()
      fonts?.removeEventListener('loadingdone', render)
    }
  }, [counts, cropToContent, exercise, noteLabels, showClef, showTimeSignature])

  const { labels = [], countLabels = [], viewBox } = layout ?? {}

  return (
    <div
      aria-label={label}
      className={cn(
        'relative w-full overflow-hidden rounded-xl bg-bhda-surface text-bhda-notation shadow-sm',
        className,
      )}
      role="img"
    >
      <div ref={outputRef} />
      {layout && hasOverlay && (
        <Overlay
          clock={clock}
          exercise={exercise}
          layout={layout}
          ref={overlayRef}
        />
      )}
      {layout && viewBox && (labels.length > 0 || countLabels.length > 0) && (
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full text-bhda-text/70"
          preserveAspectRatio="xMidYMid meet"
          viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`}
        >
          {labels.map(({ eventIndex, text, x, y }, labelIndex) => (
            <text
              data-note-label-index={eventIndex}
              dominantBaseline="hanging"
              fill="currentColor"
              {...ANNOTATION_FONT}
              key={`${eventIndex}-${labelIndex}`}
              textAnchor="middle"
              x={x}
              y={y}
            >
              {text}
            </text>
          ))}
          {countLabels.map(({ text, tick, x, y }, countIndex) => (
            <text
              data-count-tick={tick}
              dominantBaseline="hanging"
              fill="currentColor"
              {...ANNOTATION_FONT}
              key={`${tick}-${countIndex}`}
              textAnchor="middle"
              x={x}
              y={y}
            >
              {text}
            </text>
          ))}
        </svg>
      )}
    </div>
  )
}
