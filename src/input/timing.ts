export type AudioClock = () => number

type OutputTimeline = Pick<
  AudioContext,
  'currentTime' | 'sampleRate' | 'state' | 'getOutputTimestamp'
>

/** Read the audible clock for keyboard, touch, scoring and visuals. */
export function createOutputClock(
  getContext: () => OutputTimeline | undefined,
): AudioClock {
  let outputLagMs = 0
  let lastAudibleMs = 0
  let lastWallMs: number | undefined
  let lastRenderMs = 0
  let earliestFreshSample = -Infinity
  let lastSampleTime: number | undefined

  return () => {
    const context = getContext()
    if (!context) return 0
    const wallMs = performance.now()
    const renderMs = context.currentTime * 1000
    const sample = context.getOutputTimestamp?.()
    const sampledAt = sample?.performanceTime
    const sampledOutput = sample?.contextTime
    // A healthy render clock advances in blocks of 128 frames. Within a block,
    // interpolate the output timestamp freely. A wall-clock gap beyond two
    // blocks signals a pause even if the tab missed the suspended state.
    const twoBlocksMs = 256000 / context.sampleRate
    if (context.state !== 'running') {
      earliestFreshSample = wallMs
    } else if (lastWallMs !== undefined) {
      const renderAdvance = Math.max(0, renderMs - lastRenderMs)
      const latestPrePauseMs = lastWallMs + renderAdvance
      if (wallMs - latestPrePauseMs > twoBlocksMs) {
        // Only this much audio could have rendered before the pause. A sample
        // later than that is already from the resumed output device.
        earliestFreshSample = Math.max(earliestFreshSample, latestPrePauseMs)
      }
    }
    lastWallMs = wallMs
    lastRenderMs = renderMs

    let audibleMs = renderMs - outputLagMs
    if (
      sampledAt !== undefined &&
      sampledAt > 0 &&
      sampledAt >= earliestFreshSample &&
      sampledOutput !== undefined &&
      Number.isFinite(sampledOutput)
    ) {
      const projected = sampledOutput * 1000 + (wallMs - sampledAt)
      if (Number.isFinite(projected) && projected <= renderMs) {
        audibleMs = projected
        if (sampledAt !== lastSampleTime) {
          lastSampleTime = sampledAt
          outputLagMs = renderMs - projected
        }
      }
    }
    lastAudibleMs = Math.max(lastAudibleMs, audibleMs)
    return lastAudibleMs
  }
}
