import type { TransportTiming } from '@/audio'
import type { Exercise } from '@/model'
import { deriveExpectedNotes } from '@/scoring'

/** All decisions use absolute milliseconds on the audio clock. */
export function createAttemptTiming(
  exercise: Exercise,
  transport: TransportTiming,
  goodMs: number,
  latencyOffsetMs: number,
) {
  const startMs = transport.exerciseStartTime * 1000
  const endMs = transport.exerciseEndTime * 1000
  const countInStartMs = transport.countInStartTime * 1000
  const firstInputMs = startMs - goodMs + latencyOffsetMs
  const finalExpectedMs = Math.max(
    ...deriveExpectedNotes(exercise).map((note) => note.expectedTimeMs),
  )
  const lastInputMs = Math.max(
    endMs,
    countInStartMs + finalExpectedMs + goodMs + latencyOffsetMs,
  )

  return {
    acceptsInput(timeMs: number) {
      return timeMs >= firstInputMs && timeMs <= lastInputMs
    },
    phaseAt(timeMs: number) {
      if (timeMs > lastInputMs) return 'results'
      if (timeMs >= endMs) return 'grace'
      if (timeMs >= startMs) return 'playing'
      return 'countIn'
    },
    countInBeat(timeMs: number) {
      const beat =
        Math.floor(((timeMs - countInStartMs) * transport.tempo) / 60000) + 1
      return Math.max(1, Math.min(exercise.timeSignature.beats, beat))
    },
  }
}
