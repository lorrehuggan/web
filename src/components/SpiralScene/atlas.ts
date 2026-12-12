import { ATLAS } from './layout'

/**
 * Draws the glyph atlas: 8×4 cells of 64px, white mono letters at ~57px, and
 * a filled circle in cell 0 for every dot. Caps are centred optically by
 * their measured ink bounds, not the em box.
 */
export function drawAtlas(glyphs: readonly string[], fontFamily: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = ATLAS.width
  canvas.height = ATLAS.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas

  const { cell, cols, fontPx } = ATLAS
  ctx.fillStyle = '#fff'
  ctx.font = `400 ${fontPx}px ${fontFamily}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'

  for (const [i, glyph] of glyphs.entries()) {
    const x = (i % cols) * cell + cell / 2
    const y = Math.floor(i / cols) * cell + cell / 2
    if (i === 0) {
      ctx.beginPath()
      ctx.arc(x, y, fontPx / 2, 0, Math.PI * 2)
      ctx.fill()
      continue
    }
    const m = ctx.measureText(glyph)
    const ascent = m.actualBoundingBoxAscent
    const descent = m.actualBoundingBoxDescent
    ctx.fillText(glyph, x, y + (ascent - descent) / 2)
  }
  return canvas
}
