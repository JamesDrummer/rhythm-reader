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

/** Keep input and visuals on the audible clock while a resumed device refreshes its timestamps. */
export function createOutputTimeline(
  getContext: () => AudioContext | undefined,
): AudioTimeline {
  let outputLag: number | undefined
  let lastSampleTime: number | undefined
  return {
    get currentTime() {
      return getContext()?.currentTime ?? 0
    },
    getOutputTimestamp() {
      const context = getContext()
      const now = performance.now()
      const sample = context?.getOutputTimestamp?.()
      if (
        !context ||
        !sample?.performanceTime ||
        sample.contextTime === undefined
      ) {
        return {
          contextTime: Math.max(
            0,
            (context?.currentTime ?? 0) - (outputLag ?? 0),
          ),
          performanceTime: now,
        }
      }
      const projected =
        sample.contextTime + (now - sample.performanceTime) / 1000
      const renderTime = context.currentTime
      if (
        sample.performanceTime !== lastSampleTime &&
        projected <= renderTime &&
        context.state === 'running'
      ) {
        lastSampleTime = sample.performanceTime
        outputLag = renderTime - projected
      }
      const audibleLimit =
        outputLag === undefined ? sample.contextTime : renderTime - outputLag
      return {
        contextTime: Math.min(
          projected,
          Math.max(sample.contextTime, audibleLimit),
        ),
        performanceTime: now,
      }
    },
  }
}
