/**
 * Where each design sits in the head's texture atlas: its kind, size and how
 * often the layout picks it, shelf-packed into the texture. Kept apart from the
 * drawing (`atlas`) so the layout, which only needs these rectangles, can be
 * worked out in a worker without shipping the drawing code to it.
 */

export type TileKind = 'plate' | 'paper' | 'screen'

export interface AtlasCell {
  readonly kind: TileKind
  /** Pixel rectangle inside the atlas. */
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  /** How often the layout picks this design, relative to the others of its kind. */
  readonly weight: number
}

interface DesignSpec {
  readonly id: string
  readonly kind: TileKind
  readonly w: number
  readonly h: number
  /** Defaults to 1. Loud designs (single glyphs, flat swatches) are picked less often. */
  readonly weight?: number
}

export const ATLAS_SIZE = 2048
/** Space between cells, filled with each cell's own edge colour so mipmaps don't bleed. */
export const GUTTER = 8

/** Every design, in atlas order. `atlas` draws each one by its id. */
export const DESIGN_SPECS = [
  { id: 'plate0', kind: 'plate', w: 384, h: 384 },
  { id: 'plate1', kind: 'plate', w: 384, h: 384 },
  { id: 'plate2', kind: 'plate', w: 384, h: 384 },
  { id: 'plate3', kind: 'plate', w: 384, h: 384 },
  // Screens.
  { id: 'ledgerRs', kind: 'screen', w: 304, h: 208 },
  { id: 'toolsRs', kind: 'screen', w: 304, h: 192 },
  { id: 'mergeRs', kind: 'screen', w: 304, h: 192 },
  { id: 'syncTs', kind: 'screen', w: 304, h: 160 },
  { id: 'serverTs', kind: 'screen', w: 304, h: 160 },
  { id: 'requestJson', kind: 'screen', w: 224, h: 160 },
  { id: 'terminalBuild', kind: 'screen', w: 304, h: 192 },
  { id: 'terminalGit', kind: 'screen', w: 304, h: 160 },
  { id: 'diff', kind: 'screen', w: 304, h: 192 },
  { id: 'commits', kind: 'screen', w: 224, h: 272 },
  { id: 'hex', kind: 'screen', w: 224, h: 272 },
  { id: 'meter', kind: 'screen', w: 304, h: 160 },
  { id: 'glyphScope', kind: 'screen', w: 208, h: 208, weight: 0.3 },
  { id: 'glyphClosure', kind: 'screen', w: 208, h: 208, weight: 0.3 },
  { id: 'glyphBorrow', kind: 'screen', w: 208, h: 208, weight: 0.3 },
  { id: 'glyphFunction', kind: 'screen', w: 208, h: 208, weight: 0.3 },
  // Paper.
  { id: 'note0', kind: 'paper', w: 288, h: 208 },
  { id: 'note1', kind: 'paper', w: 224, h: 272 },
  { id: 'note2', kind: 'paper', w: 224, h: 272 },
  { id: 'note3', kind: 'paper', w: 288, h: 208 },
  { id: 'note4', kind: 'paper', w: 288, h: 176 },
  { id: 'note5', kind: 'paper', w: 224, h: 224 },
  { id: 'readme', kind: 'paper', w: 224, h: 288 },
  { id: 'spec', kind: 'paper', w: 208, h: 224 },
  { id: 'wireframeWide', kind: 'paper', w: 288, h: 208 },
  { id: 'wireframeTall', kind: 'paper', w: 224, h: 272 },
  { id: 'chart', kind: 'paper', w: 288, h: 208 },
  { id: 'plateCardTall', kind: 'paper', w: 224, h: 288 },
  { id: 'plateCardWide', kind: 'paper', w: 288, h: 240 },
  { id: 'swatchTan', kind: 'paper', w: 160, h: 160, weight: 0.5 },
  { id: 'swatchSignal', kind: 'paper', w: 208, h: 128, weight: 0.5 },
  { id: 'swatchSky', kind: 'paper', w: 144, h: 192, weight: 0.5 },
  { id: 'swatchBlank', kind: 'paper', w: 208, h: 144, weight: 0.5 },
  { id: 'swatchStock', kind: 'paper', w: 144, h: 144, weight: 0.5 },
  { id: 'index001', kind: 'paper', w: 256, h: 160, weight: 0.2 },
  { id: 'indexVersion', kind: 'paper', w: 256, h: 160, weight: 0.2 },
  { id: 'indexRust', kind: 'paper', w: 176, h: 176, weight: 0.2 },
  { id: 'indexTypeScript', kind: 'paper', w: 176, h: 176, weight: 0.2 },
  { id: 'heatmap', kind: 'paper', w: 288, h: 144 },
  { id: 'diagram', kind: 'paper', w: 288, h: 192 },
  { id: 'specimen', kind: 'paper', w: 208, h: 256, weight: 0.2 },
  { id: 'checklist', kind: 'paper', w: 208, h: 240 },
  { id: 'receipt', kind: 'paper', w: 160, h: 288 },
  { id: 'table', kind: 'paper', w: 288, h: 192 },
  { id: 'printoutSync', kind: 'paper', w: 304, h: 144 },
  { id: 'printoutMerge', kind: 'paper', w: 304, h: 176 },
  { id: 'fileTree', kind: 'screen', w: 192, h: 256 },
  { id: 'graph', kind: 'screen', w: 256, h: 192 },
  { id: 'pipeline', kind: 'screen', w: 256, h: 160 },
  { id: 'wave', kind: 'screen', w: 288, h: 128 },
] as const satisfies readonly DesignSpec[]

export type DesignId = (typeof DESIGN_SPECS)[number]['id']

/** Shelf-packs the designs. Deterministic, so the layout can be built before drawing. */
function pack(): AtlasCell[] {
  let x = GUTTER
  let y = GUTTER
  let shelf = 0
  // Tallest first keeps the shelves tight; the order of the cells still follows DESIGN_SPECS.
  const order: { design: DesignSpec; index: number }[] = []
  DESIGN_SPECS.forEach((design, index) => {
    const at = order.findIndex((entry) => entry.design.h < design.h)
    order.splice(at < 0 ? order.length : at, 0, { design, index })
  })
  const placed: AtlasCell[] = []
  for (const { design, index } of order) {
    if (x + design.w + GUTTER > ATLAS_SIZE) {
      x = GUTTER
      y += shelf + GUTTER
      shelf = 0
    }
    placed[index] = {
      kind: design.kind,
      x,
      y,
      w: design.w,
      h: design.h,
      weight: design.weight ?? 1,
    }
    x += design.w + GUTTER
    shelf = Math.max(shelf, design.h)
  }
  if (y + shelf > ATLAS_SIZE) throw new Error('HeadScene: atlas designs overflow the texture')
  return placed
}

export const ATLAS_CELLS: readonly AtlasCell[] = pack()
