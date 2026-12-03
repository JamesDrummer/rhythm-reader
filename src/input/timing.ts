import type { AudioTimeline } from './types'

/**
 * Maps performance.now() onto the Web Audio clock. getOutputTimestamp gives
 * the browser's measured relationship between the two clocks. Older Safari
 * versions fall back to currentTime, sampled in the same event handler.
 */
export function performanceTimeToAudioTimeMs(
  timeline: AudioTimeline,
  performanceTimeMs = performance.now(),
): number {
  const timestamp = timeline.getOutputTimestamp?.()
  const contextTime = timestamp?.contextTime
  const outputPerformanceTime = timestamp?.performanceTime

  if (
    contextTime !== undefined &&
    outputPerformanceTime !== undefined &&
    Number.isFinite(contextTime) &&
    Number.isFinite(outputPerformanceTime) &&
    outputPerformanceTime > 0
  ) {
    const projected =
      contextTime * 1_000 + (performanceTimeMs - outputPerformanceTime)
    // A stale output timestamp after an interruption cannot advance past the render clock.
    return Math.min(projected, timeline.currentTime * 1_000)
  }

  return timeline.currentTime * 1_000
}
