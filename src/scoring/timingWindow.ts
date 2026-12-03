// Nanosecond precision keeps inclusive millisecond windows stable after clock conversions.
export function afterTimingEdge(timeMs: number, edgeMs: number): boolean {
  return timeMs - edgeMs > 0.000001
}
