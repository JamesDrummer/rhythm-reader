import type { PointerEvent } from 'react'
import type { TouchPadInput } from '@/input'
import type { Voice } from '@/model'
import { cn } from '@/lib/utils'

const PADS: readonly { voice: Voice; label: string; hint: string }[] = [
  { voice: 'kick', label: 'Kick', hint: 'Bass drum' },
  { voice: 'snare', label: 'Snare', hint: 'Backbeat' },
  { voice: 'hihat', label: 'Hi-hat', hint: 'Timekeeper' },
]

interface TouchPadsProps {
  disabled?: boolean
  eligibleVoices?: readonly Voice[]
  source: TouchPadInput
  voices?: readonly Voice[]
}

export function TouchPads({
  disabled = false,
  eligibleVoices,
  source,
  voices,
}: TouchPadsProps) {
  const strike = (event: PointerEvent<HTMLButtonElement>, voice: Voice) => {
    event.preventDefault()
    source.pointerDown(voice)
  }

  const visiblePads = voices
    ? PADS.filter(({ voice }) => voices.includes(voice))
    : PADS

  return (
    <div
      aria-label="Drum touch pads"
      className={cn(
        'grid gap-2 sm:gap-3',
        visiblePads.length === 1
          ? 'grid-cols-1'
          : visiblePads.length === 2
            ? 'grid-cols-2'
            : 'grid-cols-3',
      )}
      role="group"
    >
      {visiblePads.map(({ hint, label, voice }) => {
        const waiting =
          eligibleVoices !== undefined && !eligibleVoices.includes(voice)
        return (
          <button
            aria-disabled={disabled || waiting}
            aria-label={`Play ${label}`}
            className={cn(
              'min-h-24 touch-none select-none rounded-xl border-2 border-bhda-accent bg-bhda-surface px-2 py-3 text-bhda-accent shadow-[0_4px_0_rgb(var(--bhda-primary))] transition-[transform,background-color,color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bhda-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bhda-background sm:min-h-32 sm:px-4 sm:py-4',
              disabled || waiting
                ? 'cursor-not-allowed opacity-50'
                : 'active:translate-y-1 active:border-bhda-purple active:bg-bhda-purple active:text-bhda-on-primary active:shadow-none',
            )}
            disabled={disabled}
            key={voice}
            onContextMenu={(event) => event.preventDefault()}
            onPointerDown={(event) => strike(event, voice)}
            type="button"
          >
            <span className="block text-sm font-bold sm:text-base">
              {label}
            </span>
            <span className="mt-1 hidden text-xs font-medium opacity-70 sm:block sm:text-sm">
              {hint}
            </span>
          </button>
        )
      })}
    </div>
  )
}
