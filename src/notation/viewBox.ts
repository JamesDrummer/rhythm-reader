import type { LayoutBox, NotationLayout } from './types'

export function effectiveViewBox(layout: NotationLayout) {
  return (
    layout.viewBox ?? {
      x: 0,
      y: 0,
      width: layout.width,
      height: layout.height,
    }
  )
}

export function svgViewBox({ x, y, width, height }: LayoutBox) {
  return `${x} ${y} ${width} ${height}`
}
