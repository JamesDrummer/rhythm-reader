import { describe, expect, it } from 'vitest'
import type { Level } from '@/model'
import { parseLibraryJson, serialiseLibrary } from './libraryFormat'

const mixedLevel: Level = {
  id: 'custom-mixed-level',
  title: 'Mixed grids',
  description: 'Binary and ternary reading.',
  order: 100,
  custom: true,
  guide: [
    {
      text: 'Count each beat, then place the off-beat notes halfway between.',
      key: [
        {
          label: 'Paired 8th notes',
          bars: 1,
          events: [
            { voice: 'hihat', tick: 0, duration: 240 },
            { voice: 'hihat', tick: 240, duration: 240 },
          ],
          notationSystems: 1,
          counts: [
            { tick: 0, text: '1' },
            { tick: 240, text: '&' },
          ],
        },
        {
          label: 'Quarter-note snare',
          bars: 1,
          events: [{ voice: 'snare', tick: 0, duration: 480 }],
          notationSystems: 1,
          noteLabels: [{ eventIndex: 0, text: 'Beat one' }],
        },
      ],
    },
  ],
  exercises: [
    {
      id: 'custom-mixed-exercise',
      title: 'Straight into triplets',
      tempo: 72,
      timeSignature: { beats: 4, beatValue: 4 },
      bars: 2,
      events: [
        { voice: 'snare', tick: 120, duration: 120 },
        {
          voice: 'kick',
          tick: 640,
          duration: 160,
          tuplet: { num: 3, den: 2 },
        },
      ],
      notationSystems: 2,
      tier: 'intermediate',
      listenFirstAllowed: true,
      modes: ['playAlong', 'memorise'],
    },
  ],
}

describe('built-in library JSON format', () => {
  it('round-trips custom content as grouped built-in definitions', () => {
    const json = serialiseLibrary([mixedLevel])
    const exported = JSON.parse(json) as Array<{
      exercises: Array<Record<string, unknown>>
    }>

    expect(json).toContain('"groups"')
    expect(exported[0].exercises[0]).not.toHaveProperty('events')
    expect(json).not.toContain('"custom"')
    expect(parseLibraryJson(json)).toEqual([
      { ...mixedLevel, custom: undefined },
    ])
  })

  it('gives clear errors for malformed files and invalid group data', () => {
    expect(() => parseLibraryJson('{broken')).toThrow(
      'The selected file is not valid JSON.',
    )
    expect(() =>
      parseLibraryJson(
        JSON.stringify([
          {
            id: 'bad',
            title: 'Bad level',
            description: 'Invalid data',
            order: 1,
            exercises: [
              {
                id: 'bad-exercise',
                title: 'Bad exercise',
                tempo: 70,
                timeSignature: { beats: 4, beatValue: 4 },
                bars: 1,
                groups: [{ voice: 'cowbell', duration: 120, ticks: [0] }],
                tier: 'beginner',
                listenFirstAllowed: false,
                modes: ['playAlong'],
              },
            ],
          },
        ]),
      ),
    ).toThrow('levels[0].exercises[0].groups[0].voice')
  })

  it('reports invalid guide key events at their library path', () => {
    const invalidGuideLevel: Level = {
      ...mixedLevel,
      custom: undefined,
      guide: [
        {
          text: 'This key runs beyond its bar.',
          key: [
            {
              label: 'Invalid key',
              bars: 1,
              events: [{ voice: 'snare', tick: 1800, duration: 240 }],
            },
          ],
        },
      ],
    }

    expect(() =>
      parseLibraryJson(serialiseLibrary([invalidGuideLevel])),
    ).toThrow('levels[0].guide[0].key[0].events[0]')
  })

  it('round-trips a count-only guide key', () => {
    const level = structuredClone(mixedLevel)
    level.guide![0].key![0].events = []
    expect(parseLibraryJson(serialiseLibrary([level]))[0].guide).toEqual(
      level.guide,
    )
  })

  it('rejects a straight note that the guide would engrave as a triplet', () => {
    const level = structuredClone(mixedLevel)
    level.guide![0].key![0].events = [
      { voice: 'snare', tick: 0, duration: 160, tuplet: { num: 3, den: 2 } },
      { voice: 'snare', tick: 160, duration: 240 },
    ]
    expect(() => parseLibraryJson(serialiseLibrary([level]))).toThrow(
      'levels[0].guide[0].key[0].events[1]: Inconsistent tuplet at tick 160',
    )
  })

  it('preserves a two-system hand chord with different written subdivisions', () => {
    const level = structuredClone(mixedLevel)
    const key = level.guide![0].key![0]
    key.notationSystems = 2
    key.events = [
      { voice: 'hihat', tick: 0, duration: 480 },
      { voice: 'snare', tick: 0, duration: 160, tuplet: { num: 3, den: 2 } },
    ]
    expect(parseLibraryJson(serialiseLibrary([level]))[0].guide).toEqual(
      level.guide,
    )
  })

  it('preserves interlocking hands with overlapping written values', () => {
    const level = structuredClone(mixedLevel)
    const key = level.guide![0].key![0]
    key.notationSystems = 2
    key.events = [
      { voice: 'hihat', tick: 0, duration: 240 },
      { voice: 'snare', tick: 120, duration: 120 },
      { voice: 'hihat', tick: 240, duration: 240 },
    ]
    const [imported] = parseLibraryJson(serialiseLibrary([level]))
    expect(imported.guide![0].key![0]).toEqual(key)
  })

  it('identifies a guide note that would be shortened by the next hit', () => {
    const level = structuredClone(mixedLevel)
    level.guide![0].key![0].events[0].duration = 480
    expect(() => parseLibraryJson(serialiseLibrary([level]))).toThrow(
      'Overlapping written durations at tick 0',
    )
  })

  it('identifies the onset that cuts a hand note off the grid', () => {
    const level = structuredClone(mixedLevel)
    level.guide![0].key![0].events = [
      { voice: 'hihat', tick: 0, duration: 480 },
      { voice: 'snare', tick: 241, duration: 120 },
    ]
    expect(() => parseLibraryJson(serialiseLibrary([level]))).toThrow(
      'levels[0].guide[0].key[0].events[1]: Unsupported notation duration: 241 ticks',
    )
  })

  it('identifies the event following an unwriteable rest', () => {
    const level = structuredClone(mixedLevel)
    level.guide![0].key![0].events = [0, 241, 960].map((tick) => ({
      voice: 'snare',
      tick,
      duration: 240,
    }))
    expect(() => parseLibraryJson(serialiseLibrary([level]))).toThrow(
      'levels[0].guide[0].key[0].events[1]: Unsupported rest of 1 ticks at tick 240',
    )
  })

  it('identifies the off-grid tuplet in a mixed group', () => {
    const level = structuredClone(mixedLevel)
    level.guide![0].key![0].events = [
      { voice: 'snare', tick: 0, duration: 160, tuplet: { num: 3, den: 2 } },
      { voice: 'snare', tick: 160, duration: 320, tuplet: { num: 3, den: 2 } },
    ]
    expect(() => parseLibraryJson(serialiseLibrary([level]))).toThrow(
      'levels[0].guide[0].key[0].events[1]: Tuplet event is off its group grid at tick 160',
    )
  })

  it('identifies the overflowing tuplet in the original event order', () => {
    const level = structuredClone(mixedLevel)
    level.guide![0].key![0].events = [
      { voice: 'snare', tick: 1760, duration: 160, tuplet: { num: 3, den: 2 } },
      { voice: 'snare', tick: 1440, duration: 240, tuplet: { num: 3, den: 2 } },
    ]
    expect(() => parseLibraryJson(serialiseLibrary([level]))).toThrow(
      'levels[0].guide[0].key[0].events[1]: A tuplet group extends beyond its bar',
    )
  })

  it('attributes an unsupported chord value to the shortest event', () => {
    const level = structuredClone(mixedLevel)
    level.guide![0].key![0].events = [
      { voice: 'hihat', tick: 0, duration: 480 },
      { voice: 'snare', tick: 0, duration: 121 },
    ]
    expect(() => parseLibraryJson(serialiseLibrary([level]))).toThrow(
      'levels[0].guide[0].key[0].events[1]: Unsupported notation duration: 121 ticks',
    )
  })

  it('rejects a guide duration that cannot be engraved at its library path', () => {
    const level = structuredClone(mixedLevel)
    level.guide![0].key![0].events[0].duration = 121
    expect(() => parseLibraryJson(serialiseLibrary([level]))).toThrow(
      /levels\[0\].guide\[0\].key\[0\].*Unsupported notation duration: 121 ticks/,
    )
  })

  it('reports out-of-range guide key note labels at their library path', () => {
    const invalidGuideLevel: Level = {
      ...mixedLevel,
      custom: undefined,
      guide: [
        {
          text: 'This key label references a missing event.',
          key: [
            {
              label: 'Quarter-note snare',
              bars: 1,
              events: [{ voice: 'snare', tick: 0, duration: 480 }],
              noteLabels: [{ eventIndex: 1, text: 'Missing note' }],
            },
          ],
        },
      ],
    }

    expect(() =>
      parseLibraryJson(serialiseLibrary([invalidGuideLevel])),
    ).toThrow('levels[0].guide[0].key[0].noteLabels[0].eventIndex')
  })

  it.each([-1, 1.5, 1920])(
    'reports invalid guide count tick %s at its library path',
    (tick) => {
      const invalidGuideLevel: Level = {
        ...mixedLevel,
        custom: undefined,
        guide: [
          {
            text: 'This count sits outside the snippet.',
            key: [
              {
                label: 'Invalid count',
                bars: 1,
                events: [{ voice: 'snare', tick: 0, duration: 480 }],
                counts: [{ tick, text: '1' }],
              },
            ],
          },
        ],
      }

      expect(() =>
        parseLibraryJson(serialiseLibrary([invalidGuideLevel])),
      ).toThrow('levels[0].guide[0].key[0].counts[0].tick')
    },
  )

  it('reports empty guide count text at its library path', () => {
    const invalidGuideLevel: Level = {
      ...mixedLevel,
      custom: undefined,
      guide: [
        {
          text: 'This count has no text.',
          key: [
            {
              label: 'Invalid count',
              bars: 1,
              events: [{ voice: 'snare', tick: 0, duration: 480 }],
              counts: [{ tick: 0, text: ' ' }],
            },
          ],
        },
      ],
    }

    expect(() =>
      parseLibraryJson(serialiseLibrary([invalidGuideLevel])),
    ).toThrow('levels[0].guide[0].key[0].counts[0].text')
  })
})
