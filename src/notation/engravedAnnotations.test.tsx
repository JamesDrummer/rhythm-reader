import { cleanup, render, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { AUDIO_DEMO_EXERCISE } from '@/audio/demoExercise'
import { Notation } from './Notation'

afterEach(cleanup)
it('fits simultaneous instrument labels below the downward kick stem', () => {
  const { container: tile } = render(
    <Notation
      exercise={{
        ...AUDIO_DEMO_EXERCISE,
        bars: 1,
        events: [
          { voice: 'kick', tick: 0, duration: 480 },
          { voice: 'snare', tick: 0, duration: 480 },
        ],
      }}
      noteLabels={[
        { eventIndex: 0, text: 'Bass drum' },
        { eventIndex: 1, text: 'Snare drum' },
      ]}
      cropToContent
    />,
  )
  const kick = within(tile).getByText('Bass drum')
  const snare = within(tile).getByText('Snare drum')
  expect(
    Math.abs(Number(snare.getAttribute('y')) - Number(kick.getAttribute('y'))),
  ).toBeGreaterThanOrEqual(12)
  const stems = [...tile.querySelectorAll('.vf-stem path')]
  const stemYs = [
    ...stems
      .map((stem) => stem.getAttribute('d'))
      .join(' ')
      .matchAll(/[ML]\s*[-.\d]+[ ,]+([-.\d]+)/g),
  ].map((match) => Number(match[1]))
  expect(stemYs.length).toBeGreaterThan(1)
  expect(
    Number(within(tile).getByText('Bass drum').getAttribute('y')),
  ).toBeGreaterThan(Math.max(...stemYs))
})

it('places the triplet count above the engraved numeral', () => {
  // jsdom has no SVG text metrics. Supply the numeral bounds measured in Chrome.
  const original = Object.getOwnPropertyDescriptor(
    SVGElement.prototype,
    'getBBox',
  )
  Object.defineProperty(SVGElement.prototype, 'getBBox', {
    configurable: true,
    value(this: SVGElement) {
      return this.matches('.vf-tuplet text')
        ? new DOMRect(98.7, 64.7, 12.2, 15.3)
        : new DOMRect(110, 85, 2, 2)
    },
  })
  try {
    const { container: tile } = render(
      <Notation
        exercise={{
          ...AUDIO_DEMO_EXERCISE,
          bars: 1,
          events: [0, 160, 320].map((tick) => ({
            voice: 'snare',
            tick,
            duration: 160,
            tuplet: { num: 3, den: 2 },
          })),
        }}
        counts={[{ tick: 160, text: 'trip' }]}
        cropToContent
      />,
    )
    expect(tile.querySelector('.vf-tuplet text')).toBeInTheDocument()
    const count = within(tile).getByText('trip')
    expect(Number(count.getAttribute('y')) + 12).toBeLessThan(64.7)
  } finally {
    if (original)
      Object.defineProperty(SVGElement.prototype, 'getBBox', original)
    else Reflect.deleteProperty(SVGElement.prototype, 'getBBox')
  }
})

it('centres the opening count on the engraved rest', () => {
  const { container } = render(
    <Notation
      exercise={{
        ...AUDIO_DEMO_EXERCISE,
        bars: 1,
        events: [{ voice: 'snare', tick: 240, duration: 240 }],
      }}
      guideKey
      counts={[{ tick: 0, text: '(1)' }]}
    />,
  )
  const symbol = container.querySelector('.vf-stavenote')
  expect(symbol?.textContent).toContain('\uE4E6')
  const box = symbol!.querySelector('rect')!
  const restCentre =
    Number(box.getAttribute('x')) + Number(box.getAttribute('width')) / 2
  expect(
    Number(container.querySelector('[data-count-tick="0"]')?.getAttribute('x')),
  ).toBeCloseTo(restCentre)
})
