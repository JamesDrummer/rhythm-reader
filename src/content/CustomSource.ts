import { assertValidLevels } from './validation'
import type { CatalogueScope, WritableExerciseSource } from './types'
import type { Level } from '@/model'

export const CUSTOM_LEVELS_STORAGE_PREFIX = 'rhythm-reader:custom-levels:v1'

function storageKey(scope: CatalogueScope): string {
  return `${CUSTOM_LEVELS_STORAGE_PREFIX}:${scope.learnerId}`
}

function browserStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export class CustomSource implements WritableExerciseSource {
  private readonly storage: Storage | null
  private readonly listeners = new Set<() => void>()

  constructor(storage: Storage | null = browserStorage()) {
    this.storage = storage
  }

  loadLevels(scope: CatalogueScope): Promise<readonly Level[]> {
    try {
      const raw = this.storage?.getItem(storageKey(scope))
      if (!raw) return Promise.resolve([])
      const levels = JSON.parse(raw) as Level[]
      assertValidLevels(levels)
      return Promise.resolve(
        levels.map((level) => ({ ...level, custom: true })),
      )
    } catch {
      return Promise.resolve([])
    }
  }

  saveLevels(scope: CatalogueScope, levels: readonly Level[]): Promise<void> {
    assertValidLevels(levels)
    const storedLevels = levels.map(
      ({ description, exercises, guide, id, order, title }): Level => ({
        id,
        title,
        description,
        order,
        exercises,
        guide,
      }),
    )
    this.storage?.setItem(storageKey(scope), JSON.stringify(storedLevels))
    this.listeners.forEach((listener) => listener())
    return Promise.resolve()
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}

export function mergeImportedLevels(
  customLevels: readonly Level[],
  imported: readonly Level[],
): Level[] {
  const mergedLevels = customLevels.map((level) => ({ ...level }))
  for (const importedLevel of imported) {
    const existingIndex = mergedLevels.findIndex(
      (level) => level.id === importedLevel.id,
    )
    if (existingIndex >= 0) {
      const existingGuide = mergedLevels[existingIndex].guide ?? []
      const knownSections = new Set(
        existingGuide.map((section) => JSON.stringify(section)),
      )
      const addedSections = (importedLevel.guide ?? []).filter(
        (section) => !knownSections.has(JSON.stringify(section)),
      )
      mergedLevels[existingIndex] = {
        ...mergedLevels[existingIndex],
        ...(addedSections.length
          ? { guide: [...existingGuide, ...addedSections] }
          : {}),
        exercises: [
          ...mergedLevels[existingIndex].exercises,
          ...importedLevel.exercises,
        ],
      }
    } else {
      mergedLevels.push({ ...importedLevel, custom: true })
    }
  }
  return mergedLevels
}
