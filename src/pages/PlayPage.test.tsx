import { StrictMode } from 'react'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Exercise } from '@/model'
import { saveDeviceLatencyOffset, type InputHit } from '@/input'
import { BUILT_IN_LEVELS, CustomSource } from '@/content'
import { LocalStorageProgressStore } from '@/progress'
import { PlayPage } from './PlayPage'

const audio = vi.hoisted(() => {
  let state: AudioContextState = 'suspended'
  let currentTime = 0
  const close = vi.fn(() => {
    state = 'closed'
    return Promise.resolve()
  })
  const context = {
    sampleRate: 48000,
    getOutputTimestamp: vi.fn<() => AudioTimestamp>(),
    get currentTime() {
      return currentTime
    },
    get state() {
      return state
    },
    close,
  }

  return {
    close,
    context,
    advanceTo(time: number) {
      currentTime = time
    },
    reset() {
      state = 'suspended'
      currentTime = 0
      context.getOutputTimestamp.mockReset()
      close.mockClear()
    },
    suspend() {
      state = 'suspended'
    },
    unlock() {
      state = 'running'
    },
  }
})

const transport = vi.hoisted(() => {
  type Callbacks = {
    onExerciseEnd?: () => void
  }
  let callbacks: Callbacks = {}

  return {
    finish() {
      callbacks.onExerciseEnd?.()
    },
    reset() {
      callbacks = {}
    },
    setCallbacks(nextCallbacks: Callbacks = {}) {
      callbacks = nextCallbacks
    },
  }
})

const inputs = vi.hoisted(() => ({
  keyboard: [] as { emit(hit: InputHit): void }[],
  touch: [] as object[],
  reset() {
    this.keyboard.length = 0
    this.touch.length = 0
  },
}))

vi.mock('@/audio', () => {
  class FakeSamplePlayer {
    isUnlocked = false

    unlock() {
      audio.unlock()
      this.isUnlocked = true
      return Promise.resolve()
    }

    preload() {
      return Promise.resolve()
    }

    playNow() {}
  }

  class FakeTransport {
    start(exercise: Exercise, _mode: unknown, callbacks = {}) {
      transport.setCallbacks(callbacks)
      const barSeconds = (4 * 60) / exercise.tempo
      const end = 0.05 + barSeconds * (1 + exercise.bars)
      return {
        countInStartTime: 0.05,
        exerciseStartTime: 0.05 + barSeconds,
        exerciseEndTime: end,
        exerciseTicks: 1_920,
        tempo: exercise.tempo,
        playbackEndTime: end,
      }
    }

    startLayered(_exercise: Exercise, _hits: unknown, callbacks = {}) {
      transport.setCallbacks(callbacks)
      return this.start(_exercise, 'layered', callbacks)
    }

    stop() {}

    getPosition() {
      return { phase: 'countIn', audioTime: 0, exerciseTick: -1_920 }
    }
  }

  return {
    createAudioContext: () => audio.context,
    SamplePlayer: FakeSamplePlayer,
    Transport: FakeTransport,
  }
})

vi.mock('@/notation', () => ({
  Notation: ({ exercise }: { exercise: { title: string } }) => (
    <div role="img" aria-label={`${exercise.title} drum notation`} />
  ),
}))

vi.mock('@/input', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/input')>()

  class FakeInputSource {
    private readonly listeners = new Set<(hit: unknown) => void>()

    private active = false
    start() {
      this.active = true
    }
    stop() {
      this.active = false
    }
    emit(hit: InputHit) {
      if (this.active) this.listeners.forEach((listener) => listener(hit))
    }

    subscribe(listener: (hit: unknown) => void) {
      this.listeners.add(listener)
      return () => this.listeners.delete(listener)
    }
  }

  class FakeKeyboardInput extends FakeInputSource {
    constructor() {
      super()
      inputs.keyboard.push(this)
    }
  }

  class FakeTouchPadInput extends FakeInputSource {
    constructor() {
      super()
      inputs.touch.push(this)
    }

    pointerDown() {}
  }

  return {
    ...actual,
    createInputSources: (getContext: () => AudioContext | undefined) => ({
      positionMs: actual.createOutputClock(getContext).positionMs,
      keyboard: new FakeKeyboardInput(),
      touch: new FakeTouchPadInput(),
    }),
  }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  audio.reset()
  inputs.reset()
  transport.reset()
})

async function unlockLevelTwo() {
  const store = new LocalStorageProgressStore(localStorage)
  for (const exercise of BUILT_IN_LEVELS[0].exercises) {
    await store.recordAttempt(
      { learnerId: 'local-device' },
      { exerciseId: exercise.id, accuracyPercent: 75, stars: 2 },
      BUILT_IN_LEVELS,
    )
  }
}

function controlDisplayFrames() {
  let frame: FrameRequestCallback | undefined
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frame = callback
    return 1
  })
  return () => {
    if (!frame) throw new Error('No display frame requested')
    frame(0)
  }
}

describe('Play Along page lifecycle', () => {
  it('blocks a direct link to an exercise in a locked level', async () => {
    render(
      <MemoryRouter initialEntries={['/play/quarter-kick-pulse']}>
        <Routes>
          <Route path="play/:exerciseId" element={<PlayPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(
      await screen.findByRole('heading', {
        name: 'This one is still locked.',
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Earn more stars in the earlier levels to open it.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to level' })).toHaveAttribute(
      'href',
      `/levels/${BUILT_IN_LEVELS[1].id}`,
    )
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull()
  })

  it('still allows an exercise in an unlocked level to play', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/play/quarter-notes']}>
        <Routes>
          <Route path="play/:exerciseId" element={<PlayPage />} />
        </Routes>
      </MemoryRouter>,
    )

    const startButton = await screen.findByRole('button', { name: 'Start' })
    expect(screen.getByRole('link', { name: 'Back to level' })).toHaveAttribute(
      'href',
      `/levels/${BUILT_IN_LEVELS[0].id}`,
    )
    await user.click(startButton)
    expect(
      await screen.findByText('Get ready. Input starts after four.'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Play Snare' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Play Kick' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Play Hi-hat' })).toBeNull()
  })

  it('keeps a newly-created AudioContext open through the state update', async () => {
    const user = userEvent.setup()
    const view = render(
      <StrictMode>
        <MemoryRouter initialEntries={['/play/quarter-notes']}>
          <Routes>
            <Route path="play/:exerciseId" element={<PlayPage />} />
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    )

    await user.click(await screen.findByRole('button', { name: 'Start' }))
    await waitFor(() =>
      expect(
        screen.getByText('Get ready. Input starts after four.'),
      ).toBeInTheDocument(),
    )

    expect(audio.close).not.toHaveBeenCalled()

    view.unmount()
    await waitFor(() => expect(audio.close).toHaveBeenCalledOnce())
  })

  it('keeps the same input source instances after creating the engine', async () => {
    const user = userEvent.setup()
    const view = render(
      <MemoryRouter initialEntries={['/play/quarter-notes']}>
        <Routes>
          <Route path="play/:exerciseId" element={<PlayPage />} />
        </Routes>
      </MemoryRouter>,
    )
    const startButton = await screen.findByRole('button', { name: 'Start' })
    const keyboardBeforeStart = [...inputs.keyboard]
    const touchBeforeStart = [...inputs.touch]

    expect(keyboardBeforeStart).toHaveLength(1)
    expect(touchBeforeStart).toHaveLength(1)

    await user.click(startButton)
    await waitFor(() =>
      expect(
        screen.getByText('Get ready. Input starts after four.'),
      ).toBeInTheDocument(),
    )

    expect(inputs.keyboard).toEqual(keyboardBeforeStart)
    expect(inputs.touch).toEqual(touchBeforeStart)

    view.unmount()
  })

  it.each(['transport first', 'frame first', 'transport at the Good edge'])(
    'includes the final Good hit and saves once with %s',
    async (order) => {
      const scope = { learnerId: 'local-device' }
      saveDeviceLatencyOffset(80)
      const exercise: Exercise = {
        ...BUILT_IN_LEVELS[0].exercises[0],
        id: 'late-snare',
        tempo: 125,
        events: [
          { voice: 'snare', tick: 0, duration: 120 },
          { voice: 'snare', tick: 1800, duration: 120 },
        ],
      }
      const level = {
        ...BUILT_IN_LEVELS[0],
        id: 'late-level',
        exercises: [exercise],
      }
      await new CustomSource(localStorage).saveLevels(scope, [level])
      const runFrame = controlDisplayFrames()
      const user = userEvent.setup()
      render(
        <MemoryRouter initialEntries={['/play/late-snare']}>
          <Routes>
            <Route path="play/:exerciseId" element={<PlayPage />} />
          </Routes>
        </MemoryRouter>,
      )
      await user.click(await screen.findByRole('button', { name: 'Start' }))
      await screen.findByText('Get ready. Input starts after four.')
      act(() => {
        // The output clock trails scheduling by 40 ms. No frame has run.
        vi.spyOn(performance, 'now').mockReturnValue(1000)
        audio.advanceTo(2.085)
        audio.context.getOutputTimestamp.mockReturnValue({
          contextTime: 2.045,
          performanceTime: 1000,
        })
        inputs.keyboard[0].emit({ voice: 'snare', timeMs: 2045 })
        runFrame()
      })
      expect(screen.getByText('Perfect')).toBeInTheDocument()
      // Final snare at 3.770 s. Its +160 ms Good window extends past the bar end.
      act(() => {
        audio.advanceTo(4.05)
        audio.context.getOutputTimestamp.mockReturnValue({
          contextTime: 4.01,
          performanceTime: 1000,
        })
        runFrame()
        if (order === 'transport at the Good edge') transport.finish()
        inputs.keyboard[0].emit({ voice: 'snare', timeMs: 4010 })
        audio.advanceTo(4.055)
        audio.context.getOutputTimestamp.mockReturnValue({
          contextTime: 4.015,
          performanceTime: 1000,
        })
        inputs.keyboard[0].emit({ voice: 'snare', timeMs: 4015 })
        if (order === 'transport first') transport.finish()
        else runFrame()
      })
      expect(screen.getByText('Where your hits landed')).toBeInTheDocument()
      const progress = new LocalStorageProgressStore(localStorage)
      expect(
        (await progress.load(scope, [level])).exercises[exercise.id].attempts,
      ).toBe(1)
      act(() => {
        if (order === 'frame first') transport.finish()
        else runFrame()
      })
      const snapshot = await progress.load(scope, [level])
      expect(snapshot.exercises[exercise.id]).toMatchObject({
        attempts: 1,
        bestAccuracyPercent: 85,
      })
    },
  )

  it.each(['stale', 'unavailable', 'unseen before suspension'])(
    'waits for the output clock when resumed with a %s timestamp',
    async (sample) => {
      const runFrame = controlDisplayFrames()
      const user = userEvent.setup()
      render(
        <MemoryRouter initialEntries={['/play/quarter-notes']}>
          <Routes>
            <Route path="play/:exerciseId" element={<PlayPage />} />
          </Routes>
        </MemoryRouter>,
      )
      await user.click(await screen.findByRole('button', { name: 'Start' }))
      await screen.findByText('Get ready. Input starts after four.')
      const clock = vi.spyOn(performance, 'now').mockReturnValue(1000)
      act(() => {
        audio.advanceTo(8.03)
        audio.context.getOutputTimestamp.mockReturnValue({
          contextTime: 7.99,
          performanceTime: 1000,
        })
        runFrame()
        audio.suspend()
        clock.mockReturnValue(
          sample === 'unseen before suspension' ? 1040 : 16000,
        )
        if (sample === 'unseen before suspension') {
          // This sample advanced just before suspension, after the previous frame.
          audio.context.getOutputTimestamp.mockReturnValue({
            contextTime: 8.0,
            performanceTime: 1010,
          })
        }
        runFrame()
      })
      expect(screen.queryByText('Where your hits landed')).toBeNull()
      act(() => {
        audio.unlock()
        audio.advanceTo(8.07)
        if (sample === 'unseen before suspension') clock.mockReturnValue(1070)
        if (sample === 'unavailable')
          audio.context.getOutputTimestamp.mockReturnValue({
            contextTime: 0,
            performanceTime: 0,
          })
        runFrame()
      })
      expect(screen.queryByText('Where your hits landed')).toBeNull()
      act(() => {
        audio.advanceTo(9)
        clock.mockReturnValue(16000)
        audio.context.getOutputTimestamp.mockReturnValue({
          contextTime: 9,
          performanceTime: 16000,
        })
        runFrame()
      })
      expect(
        await screen.findByText('Where your hits landed'),
      ).toBeInTheDocument()
    },
  )

  it('settles after the one transport end notification while display frames are paused', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 1)
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/play/quarter-notes']}>
        <Routes>
          <Route path="play/:exerciseId" element={<PlayPage />} />
        </Routes>
      </MemoryRouter>,
    )
    await user.click(await screen.findByRole('button', { name: 'Start' }))
    await screen.findByText('Get ready. Input starts after four.')
    act(() => {
      audio.advanceTo(8.05)
      transport.finish()
    })
    expect(screen.queryByText('Where your hits landed')).toBeNull()
    audio.advanceTo(8.1)
    await screen.findByText('Where your hits landed')
    const snapshot = await new LocalStorageProgressStore(localStorage).load(
      { learnerId: 'local-device' },
      BUILT_IN_LEVELS,
    )
    expect(snapshot.exercises['quarter-notes'].attempts).toBe(1)
  })

  it('completes Play Along into the full results screen', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/play/quarter-notes']}>
        <Routes>
          <Route path="play/:exerciseId" element={<PlayPage />} />
        </Routes>
      </MemoryRouter>,
    )

    await user.click(await screen.findByRole('button', { name: 'Start' }))
    await waitFor(() =>
      expect(
        screen.getByText('Get ready. Input starts after four.'),
      ).toBeInTheDocument(),
    )

    act(() => {
      audio.advanceTo(10)
      transport.finish()
    })

    await waitFor(() =>
      expect(screen.getByText('Where your hits landed')).toBeInTheDocument(),
    )
    expect(screen.getByText('Play correct + my hits')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: /Next exercise/ }),
    ).toBeInTheDocument()
    expect(
      localStorage.getItem('rhythm-reader:progress:v1:local-device'),
    ).toContain('quarter-notes')
  })

  it('hides the notation after Ready and completes Memorise & Perform', async () => {
    const user = userEvent.setup()
    await unlockLevelTwo()
    render(
      <MemoryRouter initialEntries={['/play/quarter-kick-pulse']}>
        <Routes>
          <Route path="play/:exerciseId" element={<PlayPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(
      await screen.findByRole('img', {
        name: /Kick on the beat drum notation/,
      }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Memorise & Perform' }))
    await user.click(screen.getByRole('button', { name: 'Ready' }))

    await waitFor(() =>
      expect(screen.getByText('From memory…')).toBeInTheDocument(),
    )
    expect(
      screen.queryByRole('img', { name: /drum notation/ }),
    ).not.toBeInTheDocument()
    act(() => {
      audio.advanceTo(3.8)
      inputs.keyboard[0].emit({ voice: 'kick', timeMs: 3800 })
    })
    expect(screen.queryByText('Perfect')).not.toBeInTheDocument()

    act(() => {
      audio.advanceTo(10)
      transport.finish()
    })

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Kick on the beat' }),
      ).toBeInTheDocument(),
    )
    const snapshot = await new LocalStorageProgressStore(localStorage).load(
      { learnerId: 'local-device' },
      BUILT_IN_LEVELS,
    )
    expect(snapshot.exercises['quarter-kick-pulse'].bestAccuracyPercent).toBe(
      25,
    )
    expect(screen.getByText('Overall accuracy')).toBeInTheDocument()
    expect(
      screen.getByRole('img', { name: /^Hit timing timeline/ }),
    ).toBeInTheDocument()
  })

  it('returns to the level page after the final exercise', async () => {
    const user = userEvent.setup()
    const level = BUILT_IN_LEVELS[0]
    const finalExercise = level.exercises.at(-1)!
    render(
      <MemoryRouter initialEntries={[`/play/${finalExercise.id}`]}>
        <Routes>
          <Route path="play/:exerciseId" element={<PlayPage />} />
        </Routes>
      </MemoryRouter>,
    )

    await user.click(await screen.findByRole('button', { name: 'Start' }))
    act(() => {
      audio.advanceTo(20)
      transport.finish()
    })

    expect(
      await screen.findByRole('link', { name: /Back to level/ }),
    ).toHaveAttribute('href', `/levels/${level.id}`)
  })
})
