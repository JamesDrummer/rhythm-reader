import type { Voice } from '@/model'
import type { AudioClock } from './timing'
import type { InputListener, InputSource } from './types'

export class TouchPadInput implements InputSource {
  private active = false
  private readonly listeners = new Set<InputListener>()
  private readonly audioTimeMs: AudioClock

  constructor(audioTimeMs: AudioClock) {
    this.audioTimeMs = audioTimeMs
  }

  start(): void {
    this.active = true
  }

  stop(): void {
    this.active = false
  }

  subscribe(listener: InputListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  pointerDown(voice: Voice): void {
    if (!this.active) return

    const hit = {
      voice,
      timeMs: this.audioTimeMs(),
    }
    this.listeners.forEach((listener) => listener(hit))
  }
}
