export type AudioClock = () => number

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

/** Input and visuals retain the same measured output lag across device interruptions. */
export function createOutputClock(
  getContext: () => AudioContext | undefined,
): AudioClock {
  let outputLagMs: number | undefined
  let lastAudibleMs = 0
  return () => {
    const performanceTimeMs = performance.now()
    const context = getContext()
    if (!context) return 0
    const sample = context.getOutputTimestamp?.()
    const projected = projectOutputMs(sample, performanceTimeMs)
    const renderMs = context.currentTime * 1000
    const advancedMs = Math.max(0, renderMs - (outputLagMs ?? 0))
    if (projected === undefined || sample?.contextTime === undefined) {
      if (outputLagMs !== undefined) lastAudibleMs = advancedMs
      return advancedMs
    }
    // A sample captured before an interruption may arrive after it. Between
    // measured output positions, advance only as far as the render clock did.
    const upperLimit = Math.max(sample.contextTime * 1000, advancedMs)
    lastAudibleMs = Math.min(
      renderMs,
      Math.max(lastAudibleMs, Math.min(projected, upperLimit)),
    )
    outputLagMs = renderMs - lastAudibleMs
    return lastAudibleMs
  }
}
