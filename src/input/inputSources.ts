import { createOutputClock } from './timing'
import { KeyboardInput } from './KeyboardInput'
import { TouchPadInput } from './TouchPadInput'

export function createInputSources(getContext: () => AudioContext | undefined) {
  const clock = createOutputClock(getContext)
  return {
    positionMs: clock.positionMs,
    keyboard: new KeyboardInput(clock.hitTimeMs),
    touch: new TouchPadInput(clock.hitTimeMs),
  }
}
