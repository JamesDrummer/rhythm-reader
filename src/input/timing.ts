export type AudioClock = () => number

type OutputTimeline = Pick<
  AudioContext,
  'currentTime' | 'sampleRate' | 'state' | 'getOutputTimestamp'
>

/** Read the audible clock for keyboard, touch, scoring and visuals. */
export function createOutputClock(
  getContext: () => OutputTimeline | undefined,
) {
  let outputLagMs = 0
  let confirmedMs = 0
  let lastHitMs = 0
  let renderAdvancedAt: number | undefined
  let lastRenderMs = 0
  let earliestFreshSample = -Infinity
  let lastSampleTime: number | undefined

  function read(purpose: 'hit' | 'position') {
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
    const renderAdvanced =
      renderAdvancedAt === undefined || renderMs !== lastRenderMs
    if (context.state !== 'running') {
      earliestFreshSample = wallMs
    } else if (renderAdvancedAt !== undefined) {
      const renderAdvance = Math.max(0, renderMs - lastRenderMs)
      const latestPrePauseMs = renderAdvancedAt + renderAdvance
      if (wallMs - latestPrePauseMs > twoBlocksMs) {
        // Only this much audio could have rendered before the pause. A sample
        // later than that is already from the resumed output device.
        earliestFreshSample = Math.max(earliestFreshSample, latestPrePauseMs)
      }
    }
    if (renderAdvanced) {
      renderAdvancedAt = wallMs
      lastRenderMs = renderMs
    }

    let audibleMs = renderMs - outputLagMs
    let nativeProgress = renderAdvanced
    if (
      sampledAt !== undefined &&
      sampledAt > 0 &&
      sampledOutput !== undefined &&
      Number.isFinite(sampledOutput)
    ) {
      const projected = sampledOutput * 1000 + (wallMs - sampledAt)
      if (Number.isFinite(projected) && projected <= renderMs) {
        // When the gap contains both rendering and a pause, the pair could
        // belong to either side. Take the earlier of the two estimates.
        audibleMs =
          sampledAt > earliestFreshSample
            ? projected
            : Math.min(audibleMs, projected)
        if (sampledAt !== lastSampleTime) {
          nativeProgress = true
          lastSampleTime = sampledAt
          outputLagMs = renderMs - audibleMs
        }
      }
    }
    // Reads between audio updates can interpolate hits. Only native progress
    // can permanently advance the clock used to settle an attempt.
    if (nativeProgress) confirmedMs = Math.max(confirmedMs, audibleMs)
    if (purpose === 'position') return confirmedMs
    lastHitMs = Math.max(lastHitMs, confirmedMs, audibleMs)
    return lastHitMs
  }

  return { hitTimeMs: () => read('hit'), positionMs: () => read('position') }
}
