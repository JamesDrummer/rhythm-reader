import { expect, it, vi } from 'vitest'
import { createOutputClock } from './timing'
import { TouchPadInput } from './TouchPadInput'

it('holds its initial fallback position until measured output catches up', () => {
  const context = {
    currentTime: 1,
    sampleRate: 48000,
    state: 'running' as const,
    getOutputTimestamp: vi.fn<() => AudioTimestamp>(),
  }
  const clock = createOutputClock(() => context)
  const now = vi.spyOn(performance, 'now')
  try {
    now.mockReturnValue(1000)
    context.getOutputTimestamp.mockReturnValue({
      contextTime: 0,
      performanceTime: 0,
    })
    expect(clock.positionMs()).toBe(1000)
    context.currentTime = 1.016
    now.mockReturnValue(1016)
    context.getOutputTimestamp.mockReturnValue({
      contextTime: 0.916,
      performanceTime: 1016,
    })
    expect(clock.positionMs()).toBe(1000)
    context.currentTime = 1.12
    now.mockReturnValue(1120)
    context.getOutputTimestamp.mockReturnValue({
      contextTime: 1.02,
      performanceTime: 1120,
    })
    expect(clock.positionMs()).toBe(1020)
  } finally {
    now.mockRestore()
  }
})

it.each([true, false])(
  'timestamps a pad hit within one render quantum when sampled by a frame beforehand: %s',
  (sampledByFrame) => {
    const now = vi.spyOn(performance, 'now')
    try {
      const clock = createOutputClock(() => ({
        currentTime: 1.04,
        sampleRate: 48000,
        state: 'running',
        getOutputTimestamp: () => ({ contextTime: 1, performanceTime: 1000 }),
      }))
      const pad = new TouchPadInput(clock.hitTimeMs)
      const received = vi.fn()
      pad.subscribe(received)
      pad.start()
      now.mockReturnValue(1000)
      if (sampledByFrame) expect(clock.positionMs()).toBe(1000)
      now.mockReturnValue(1002)
      pad.pointerDown('snare')
      expect(received).toHaveBeenCalledWith({ voice: 'snare', timeMs: 1002 })
    } finally {
      now.mockRestore()
    }
  },
)

it.each([
  [2100, 2099, 3.969],
  [1080, 1055, 3.945],
])(
  'uses the output sample when a resumed device has a longer lag at %i ms',
  (wall, sampleTime, output) => {
    const context = {
      currentTime: 3.96,
      sampleRate: 48000,
      state: 'running' as const,
      getOutputTimestamp: vi.fn<() => AudioTimestamp>(),
    }
    const clock = createOutputClock(() => context)
    const now = vi.spyOn(performance, 'now')
    try {
      now.mockReturnValue(1000)
      context.getOutputTimestamp.mockReturnValue({
        performanceTime: 1000,
        contextTime: 3.94,
      })
      expect(clock.positionMs()).toBeCloseTo(3940)
      now.mockReturnValue(wall)
      context.currentTime = 4.02
      context.getOutputTimestamp.mockReturnValue({
        performanceTime: sampleTime,
        contextTime: output,
      })
      expect(clock.positionMs()).toBeCloseTo(3970)
    } finally {
      now.mockRestore()
    }
  },
)

it('does not extrapolate the last pre-pause sample across a stationary render clock', () => {
  const context = {
    currentTime: 4.035,
    sampleRate: 48000,
    state: 'running' as const,
    getOutputTimestamp: () => ({ contextTime: 3.995, performanceTime: 1000 }),
  }
  const clock = createOutputClock(() => context)
  const now = vi.spyOn(performance, 'now')
  try {
    now.mockReturnValue(1000)
    expect(clock.positionMs()).toBe(3995)
    now.mockReturnValue(1004)
    expect(clock.hitTimeMs()).toBe(3999)
    for (const time of [1005, 1008, 1012, 1016]) {
      now.mockReturnValue(time)
      expect(clock.positionMs()).toBe(3995)
    }
    now.mockReturnValue(1020)
    expect(clock.positionMs()).toBe(3995)
    expect(clock.hitTimeMs()).toBe(3999)
  } finally {
    now.mockRestore()
  }
})
