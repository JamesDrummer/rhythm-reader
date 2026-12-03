import { afterTimingEdge } from '@/scoring/timingWindow'
import type { TransportTiming } from '@/audio'
import { ticksPerBeat, tickToSeconds, type Exercise } from '@/model'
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
  const beatMs =
    tickToSeconds(ticksPerBeat(exercise.timeSignature), exercise.tempo) * 1000
  const firstInputMs = startMs - goodMs + latencyOffsetMs
  const finalExpectedMs = Math.max(
    ...deriveExpectedNotes(exercise).map((note) => note.expectedTimeMs),
  )
  const lastInputMs = Math.max(
    endMs,
    countInStartMs + finalExpectedMs + goodMs + latencyOffsetMs,
  )

  return {
    elapsedHitTime(timeMs: number) {
      return timeMs - latencyOffsetMs - countInStartMs
    },
    acceptsInput(timeMs: number) {
      return (
        !afterTimingEdge(firstInputMs, timeMs) &&
        !afterTimingEdge(timeMs, lastInputMs)
      )
    },
    phaseAt(timeMs: number) {
      if (afterTimingEdge(timeMs, lastInputMs)) return 'results'
      if (timeMs >= endMs) return 'grace'
      if (timeMs >= startMs) return 'playing'
      return 'countIn'
    },
    countInBeat(timeMs: number) {
      if (timeMs < countInStartMs) return null
      const beat = Math.floor((timeMs - countInStartMs) / beatMs)
      return (beat % exercise.timeSignature.beats) + 1
    },
  }
}
