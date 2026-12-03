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
  const noteTimes = deriveExpectedNotes(exercise).map(
    (note) => countInStartMs + note.expectedTimeMs,
  )
  const firstInputMs =
    Math.min(startMs, Math.min(...noteTimes) - goodMs) + latencyOffsetMs
  const lastInputMs =
    Math.max(endMs, Math.max(...noteTimes) + goodMs) + latencyOffsetMs
  const resultsMs = Math.max(endMs, lastInputMs)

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
      if (afterTimingEdge(timeMs, resultsMs)) return 'results'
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
