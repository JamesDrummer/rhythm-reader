import { expect, it } from 'vitest'
import { AUDIO_DEMO_EXERCISE } from '@/audio/demoExercise'
import { createAttemptTiming } from './attemptTiming'

it.each([-80, 80])(
  'calibrates the input boundaries around opening and trailing rests by %i ms',
  (offset) => {
    const exercise = {
      ...AUDIO_DEMO_EXERCISE,
      tempo: 60,
      bars: 1,
      events: [AUDIO_DEMO_EXERCISE.events[1]],
    }
    const timing = createAttemptTiming(
      exercise,
      {
        countInStartTime: 0,
        exerciseStartTime: 4,
        exerciseEndTime: 8,
        exerciseTicks: 1920,
        tempo: 60,
        playbackEndTime: 8,
      },
      100,
      offset,
    )
    expect(timing.eligibleVoices(3999 + offset).includes('hihat')).toBe(false)
    expect(timing.eligibleVoices(4000 + offset).includes('hihat')).toBe(true)
    expect(timing.eligibleVoices(8000 + offset).includes('hihat')).toBe(true)
    expect(timing.eligibleVoices(8001 + offset).includes('hihat')).toBe(false)
    expect(timing.phaseAt(Math.max(8000, 8000 + offset))).toBe('grace')
    expect(timing.phaseAt(Math.max(8000, 8000 + offset) + 1)).toBe('results')
  },
)
