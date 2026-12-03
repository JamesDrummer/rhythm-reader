// Nanosecond precision keeps inclusive millisecond windows stable after clock conversions.
export function afterTimingEdge(timeMs: number, edgeMs: number): boolean {
  return timeMs - edgeMs > 0.000001
}

export function beforeTimingEdge(timeMs: number, edgeMs: number): boolean {
  return afterTimingEdge(edgeMs, timeMs)
}
