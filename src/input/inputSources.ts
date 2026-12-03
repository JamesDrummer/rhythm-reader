import { createOutputClock } from './timing'
import type { InputListener } from './types'
import { KeyboardInput } from './KeyboardInput'
import { TouchPadInput } from './TouchPadInput'

export function createInputSources(getContext: () => AudioContext | undefined) {
  const clock = createOutputClock(getContext)
  const touch = new TouchPadInput(clock.hitTimeMs)
  const sources = [new KeyboardInput(clock.hitTimeMs), touch]
  return {
    touch,
    positionMs: clock.positionMs,
    start: () => sources.forEach((source) => source.start()),
    stop: () => sources.forEach((source) => source.stop()),
    subscribe(listener: InputListener) {
      const subscriptions = sources.map((source) => source.subscribe(listener))
      return () => subscriptions.forEach((unsubscribe) => unsubscribe())
    },
  }
}
