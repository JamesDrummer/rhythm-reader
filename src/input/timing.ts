import type { AudioTimeline } from './types'

export type AudioClock = (performanceTimeMs?: number) => number

function projectOutputMs(
  sample: AudioTimestamp | undefined,
  performanceTimeMs: number,
) {
  const contextTime = sample?.contextTime
  const sampledAt = sample?.performanceTime
  if (
    contextTime === undefined ||
    !Number.isFinite(contextTime) ||
    !sampledAt ||
    !Number.isFinite(sampledAt) ||
    sampledAt < 0
  )
    return undefined
  return contextTime * 1000 + (performanceTimeMs - sampledAt)
}

/** Map an input timestamp using its shared attempt clock or a standalone audio timeline. */
export function performanceTimeToAudioTimeMs(
  source: AudioTimeline | AudioClock,
  performanceTimeMs = performance.now(),
): number {
  if (typeof source === 'function') return source(performanceTimeMs)
  const projected = projectOutputMs(
    source.getOutputTimestamp?.(),
    performanceTimeMs,
  )
  const renderMs = source.currentTime * 1000
  return projected === undefined ? renderMs : Math.min(projected, renderMs)
}

/** Input and visuals retain the same measured output lag across device interruptions. */
export function createOutputClock(
  getContext: () => AudioContext | undefined,
): AudioClock {
  let outputLagMs: number | undefined
  let lastSampleTime: number | undefined
  return (performanceTimeMs = performance.now()) => {
    const context = getContext()
    if (!context) return 0
    const sample = context.getOutputTimestamp?.()
    const projected = projectOutputMs(sample, performanceTimeMs)
    const renderMs = context.currentTime * 1000
    if (projected === undefined || sample?.contextTime === undefined) {
      return Math.max(0, renderMs - (outputLagMs ?? 0))
    }
    if (
      sample.performanceTime !== lastSampleTime &&
      projected <= renderMs &&
      context.state === 'running'
    ) {
      lastSampleTime = sample.performanceTime
      outputLagMs = renderMs - projected
    }
    const sampledMs = sample.contextTime * 1000
    const audibleLimit =
      outputLagMs === undefined ? sampledMs : renderMs - outputLagMs
    return Math.min(renderMs, projected, Math.max(sampledMs, audibleLimit))
  }
}
