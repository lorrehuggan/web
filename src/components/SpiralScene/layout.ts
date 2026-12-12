/**
 * Ring and glyph layout for the spiral, in design space: the view is 2 units
 * tall, and one design pixel is 2/1080 units. The layout is randomised on
 * every load; only the system is fixed.
 */

export const MAX_RINGS = 64
/** Design units per design pixel. */
export const DESIGN_PX = 2 / 1080

/** Atlas: 8×4 cells of 64px. Cell 0 is the dot; letters follow. */
export const ATLAS = { width: 512, height: 256, cols: 8, rows: 4, cell: 64, fontPx: 57 } as const
export const DOT_GLYPH = 0
const MAX_GLYPHS = ATLAS.cols * ATLAS.rows

/** Floats per instance: aShape (radius, θ0, speed, ring) + aGlyph (glyph, size, seed, kind). */
export const STRIDE = 8
export const KIND = { letter: 0, dot: 1, centre: 2 } as const

const TINY_DOT_PX = 5
const GAP_DOT_PX = 2.5
const CENTRE_DOT_PX = 16

export interface Layout {
  /** Interleaved instance data, `STRIDE` floats per instance. */
  readonly shape: Float32Array
  readonly glyph: Float32Array
  readonly count: number
  /** Base radius and signed spin speed (rad/s) per ring. */
  readonly radii: Float32Array
  readonly speeds: Float32Array
  /** Atlas contents; index 0 is always the dot. */
  readonly glyphs: readonly string[]
}

type Item = { type: 'char'; glyph: number } | { type: 'space' | 'period' | 'tiny' }

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Smallest absolute angle between two angles. */
const angularDistance = (a: number, b: number) => {
  const d = Math.abs(a - b) % (Math.PI * 2)
  return d > Math.PI ? Math.PI * 2 - d : d
}

export function buildLayout(phrase: string, ringCount: number, random = Math.random): Layout {
  const rings = Math.min(MAX_RINGS, Math.max(2, Math.round(ringCount)))
  const text = phrase.toUpperCase()

  // Atlas glyphs: the dot first, then each distinct letter (spaces and periods need no cell).
  const glyphs = ['•']
  for (const ch of text) {
    if (ch !== ' ' && ch !== '.' && !glyphs.includes(ch) && glyphs.length < MAX_GLYPHS) {
      glyphs.push(ch)
    }
  }

  // Fill pattern: the phrase, then 1–3 tiny dots, repeated. Built per ring so the dot runs vary.
  const sequence = (): Item[] => {
    const items: Item[] = []
    for (const ch of text) {
      if (ch === ' ') items.push({ type: 'space' })
      else if (ch === '.') items.push({ type: 'period' })
      else {
        const index = glyphs.indexOf(ch)
        items.push(index > 0 ? { type: 'char', glyph: index } : { type: 'tiny' })
      }
    }
    const dots = 1 + Math.floor(random() * 3)
    for (let d = 0; d < dots; d++) items.push({ type: 'tiny' })
    return items
  }

  const shape: number[] = []
  const glyph: number[] = []
  const push = (
    radius: number,
    theta: number,
    speed: number,
    ring: number,
    g: number,
    sizePx: number,
    kind: number,
  ) => {
    shape.push(radius, theta, speed, ring)
    glyph.push(g, sizePx * DESIGN_PX, random(), kind)
  }

  const radii = new Float32Array(rings)
  const speeds = new Float32Array(rings)

  for (let i = 0; i < rings; i++) {
    const a = i / (rings - 1)
    const radius = 0.06 + 1.39 * a
    const sizePx = 14 + 16 * a
    const slots = Math.max(8, Math.floor((2 * Math.PI * radius) / (0.6 * sizePx * DESIGN_PX)))
    // Neighbours counter-rotate; inner rings spin fastest.
    const speed = (i % 2 === 0 ? 1 : -1) * (0.006 + (1 - a) * 0.029)
    radii[i] = radius
    speeds[i] = speed

    // The band: the arc of the ring that carries letters. Everything else is dots.
    const roll = random()
    const bandCentre =
      roll < 0.15 ? random() * Math.PI * 2 : 0.25 + (random() * 2 - 1) * 0.325 * Math.PI
    const halfWidth =
      roll > 0.9
        ? (0.04 + 0.06 * random()) * Math.PI
        : Math.min(0.98 * Math.PI, (0.25 + 0.35 * a + 0.3 * random()) * Math.PI)
    const edge = halfWidth * 0.45

    const items = sequence()
    let cursor = Math.floor(random() * items.length)

    for (let s = 0; s < slots; s++) {
      const theta = (s / slots) * Math.PI * 2
      const weight = 1 - smoothstep(halfWidth - edge, halfWidth, angularDistance(theta, bandCentre))
      const isLetterSlot = weight > 0.7 || (weight > 0.3 && random() < (weight - 0.3) / 0.4)

      if (!isLetterSlot) {
        push(radius, theta, speed, i, DOT_GLYPH, GAP_DOT_PX, KIND.dot)
        continue
      }

      const item = items[cursor % items.length]
      cursor++
      const letterPx = sizePx * (0.85 + 0.15 * weight)
      switch (item?.type) {
        case 'char':
          push(radius, theta, speed, i, item.glyph, letterPx, KIND.letter)
          break
        case 'period':
          // The trailing "." is a filled dot at full-stop size.
          push(radius, theta, speed, i, DOT_GLYPH, letterPx * 0.32, KIND.dot)
          break
        case 'tiny':
          push(radius, theta, speed, i, DOT_GLYPH, TINY_DOT_PX, KIND.dot)
          break
        case 'space':
        case undefined:
          break
      }
    }
  }

  // The solid dot at the exact centre.
  push(0, 0, 0, 0, DOT_GLYPH, CENTRE_DOT_PX, KIND.centre)

  return {
    shape: new Float32Array(shape),
    glyph: new Float32Array(glyph),
    count: shape.length / 4,
    radii,
    speeds,
    glyphs,
  }
}
