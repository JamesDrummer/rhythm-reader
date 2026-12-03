import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { CALIBRATION } from '@/config'
import { loadDeviceLatencyOffset } from '@/input'
import { CalibratePage } from './CalibratePage'

const audio = vi.hoisted(() => ({
  currentTime: 0,
  sampleRate: 48000,
  state: 'running',
  getOutputTimestamp: vi.fn<() => AudioTimestamp>(),
  close: vi.fn(),
}))

vi.mock('@/audio', () => ({
  createAudioContext: () => audio,
  SamplePlayer: class {
    isUnlocked = true
    preload() {
      return Promise.resolve()
    }
    playNow() {}
  },
  Transport: class {
    start() {
      return { countInStartTime: 1 }
    }
    stop() {}
  },
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
})

it('retains the measured output lag across keyboard and pad calibration taps', async () => {
  render(<CalibratePage />)
  fireEvent.click(screen.getByRole('button', { name: 'Start calibration' }))
  const pad = await screen.findByRole('button', { name: 'Play Snare' })
  const now = vi.spyOn(performance, 'now')
  for (let beat = 0; beat < CALIBRATION.tapCount; beat++) {
    const clickMs = 1000 + (beat * 60000) / CALIBRATION.tempo
    audio.currentTime = (clickMs + 80) / 1000
    now.mockReturnValue(clickMs)
    audio.getOutputTimestamp.mockReturnValue(
      beat === 0
        ? { contextTime: clickMs / 1000, performanceTime: clickMs }
        : { contextTime: 0, performanceTime: 0 },
    )
    if (beat % 2 === 0) fireEvent.keyDown(window, { code: 'KeyJ' })
    else fireEvent.pointerDown(pad)
  }
  expect(screen.getByText('Timing check complete')).toBeInTheDocument()
  expect(loadDeviceLatencyOffset()).toBeCloseTo(0, 5)
})
