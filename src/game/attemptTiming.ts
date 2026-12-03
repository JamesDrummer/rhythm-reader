import { afterTimingEdge, beforeTimingEdge } from '@/scoring/timingWindow'
import type { TransportTiming } from '@/audio'
import {
  ticksPerBeat,
  tickToSeconds,
  VOICES,
  type Voice,
  type Exercise,
} from '@/model'
import { deriveExpectedNotes } from '@/scoring'

const NO_VOICES: readonly Voice[] = []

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
  const openingVoices = VOICES.filter((voice) =>
    exercise.events.some((event) => event.tick === 0 && event.voice === voice),
  )
  const calibratedDownbeatMs = startMs + latencyOffsetMs
  const lastInputMs =
    Math.max(endMs, Math.max(...noteTimes) + goodMs) + latencyOffsetMs
  const resultsMs = Math.max(endMs, lastInputMs)

  return {
    elapsedHitTime(timeMs: number) {
      return timeMs - latencyOffsetMs - countInStartMs
    },
    eligibleVoices(timeMs: number): readonly Voice[] {
      if (
        afterTimingEdge(timeMs, lastInputMs) ||
        beforeTimingEdge(timeMs, calibratedDownbeatMs - goodMs)
      )
        return NO_VOICES
      return beforeTimingEdge(timeMs, calibratedDownbeatMs)
        ? openingVoices
        : VOICES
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
