import type { Exercise } from '@/model'

export const GUIDE_METRE = { beats: 4, beatValue: 4 } as const

export function guideNotationExercise(
  notation: Pick<Exercise, 'bars' | 'events' | 'notationSystems'>,
  id: string,
  title: string,
): Exercise {
  return {
    id,
    title,
    tempo: 60,
    timeSignature: GUIDE_METRE,
    bars: notation.bars,
    events: notation.events,
    ...(notation.notationSystems
      ? { notationSystems: notation.notationSystems }
      : {}),
    tier: 'beginner',
    listenFirstAllowed: false,
    modes: ['playAlong'],
  }
}
