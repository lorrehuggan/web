import { ATLAS_CELLS, ATLAS_SIZE, type AtlasCell, type TileKind } from './atlasCells'
import { castToSurface, headNormal } from './headField'
import {
  add,
  clamp,
  createRng,
  cross,
  dot,
  normalize,
  type Quat,
  quatFromAxisAngle,
  quatFromBasis,
  quatMultiply,
  type Rng,
  scale,
  smoothstep,
  sub,
  type Vec3,
} from './math'

/**
 * Where every tile of the head sits. Three layers, inside out:
 *
 * 1. Shell: rows of dark plates laid around the bust like brickwork.
 * 2. Cards: paper and screens resting just off the shell, densest in a band
 *    running down the face.
 * 3. Floaters: a few cards hovering well clear of the surface.
 *
 * Deterministic (seeded), so the head is the same on every visit.
 */

export interface HeadLayout {
  readonly count: number
  /** xyz per tile: centre at rest. */
  readonly center: Float32Array
  /** xyzw per tile: tile X = width, Y = height, Z = outward normal. */
  readonly quat: Float32Array
  /** width, height, thickness. */
  readonly size: Float32Array
  /** Atlas rectangle in UV space: u, v, width, height. */
  readonly uv: Float32Array
  /** seed 0–1, float 0–1 (how loosely it follows the head), kind (0 plate, 1 paper, 2 screen), spare. */
  readonly params: Float32Array
  /** Linear RGB multiplier. */
  readonly tint: Float32Array
}

interface Tile {
  center: Vec3
  quat: Quat
  width: number
  height: number
  thickness: number
  kind: TileKind
  float: number
  seed: number
  uv: readonly [number, number, number, number]
  tint: Vec3
}

/** Centre of the skull's cap; rows above it are laid by latitude. */
const CAP: Vec3 = [0, 0.34, -0.1]
const BOTTOM = -2.6
/** Texture pixels per world unit for plate crops, so seam density matches across tiles. */
const PLATE_TEXELS = 620

const PAPER_CARDS = 250
const SCREEN_CARDS = 150

const KIND_INDEX: Record<TileKind, number> = { plate: 0, paper: 1, screen: 2 }

/** The neck leans back a little; this is where its axis sits at a given height. */
function axisZ(y: number) {
  return y > -0.8 ? CAP[2] : CAP[2] - 0.115 * (-0.8 - y)
}

function frame(normal: Vec3, around: Vec3): { x: Vec3; y: Vec3 } {
  let x = sub(around, scale(normal, dot(around, normal)))
  if (dot(x, x) < 1e-6) x = cross([0, 0, 1], normal)
  x = normalize(x)
  return { x, y: cross(normal, x) }
}

function cellUv(cell: AtlasCell): readonly [number, number, number, number] {
  return [
    cell.x / ATLAS_SIZE,
    1 - (cell.y + cell.h) / ATLAS_SIZE,
    cell.w / ATLAS_SIZE,
    cell.h / ATLAS_SIZE,
  ]
}

/** A crop of a plate sheet with the tile's aspect and a constant texel density. */
function plateUv(
  cell: AtlasCell,
  width: number,
  height: number,
  rng: Rng,
): readonly [number, number, number, number] {
  const w = Math.min(cell.w, width * PLATE_TEXELS)
  const h = Math.min(cell.h, height * PLATE_TEXELS)
  const x = cell.x + rng() * (cell.w - w)
  const y = cell.y + rng() * (cell.h - h)
  return [x / ATLAS_SIZE, 1 - (y + h) / ATLAS_SIZE, w / ATLAS_SIZE, h / ATLAS_SIZE]
}

/** Uniform grid of tile indices, for "is this spot already covered" queries. */
class Grid {
  private readonly cells = new Map<number, number[]>()
  private readonly size: number
  constructor(size: number) {
    this.size = size
  }
  /** Cell coordinates packed into one number (each axis offset to stay positive). */
  private key(x: number, y: number, z: number) {
    const cx = Math.floor(x / this.size) + 512
    const cy = Math.floor(y / this.size) + 512
    const cz = Math.floor(z / this.size) + 512
    return (cx * 1024 + cy) * 1024 + cz
  }
  insert(p: Vec3, index: number) {
    const key = this.key(p[0], p[1], p[2])
    const bucket = this.cells.get(key)
    if (bucket) bucket.push(index)
    else this.cells.set(key, [index])
  }
  /** True if `test` holds for any index in the cells around `p`. */
  someNear(p: Vec3, test: (index: number) => boolean): boolean {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = this.cells.get(
            this.key(p[0] + dx * this.size, p[1] + dy * this.size, p[2] + dz * this.size),
          )
          if (bucket?.some(test)) return true
        }
      }
    }
    return false
  }
}

export function buildHeadLayout(): HeadLayout {
  const rng = createRng(20261212)
  const tiles: Tile[] = []
  const plates = ATLAS_CELLS.filter((cell) => cell.kind === 'plate')
  const papers = ATLAS_CELLS.filter((cell) => cell.kind === 'paper')
  const screens = ATLAS_CELLS.filter((cell) => cell.kind === 'screen')
  const pick = <T>(list: readonly T[]): T => {
    const item = list[Math.floor(rng() * list.length)]
    if (item === undefined) throw new Error('HeadScene: nothing to pick from')
    return item
  }
  const pickCell = (list: readonly AtlasCell[]): AtlasCell => {
    let roll = rng() * list.reduce((sum, cell) => sum + cell.weight, 0)
    let chosen = list[0]
    for (const cell of list) {
      chosen = cell
      roll -= cell.weight
      if (roll <= 0) break
    }
    if (!chosen) throw new Error('HeadScene: the atlas has no cells of this kind')
    return chosen
  }

  const shellGrid = new Grid(0.3)

  const addPlate = (p: Vec3, normal: Vec3, around: Vec3, width: number, height: number) => {
    const { x, y } = frame(normal, around)
    // Mostly thin, with the odd raised block, like a machined casing.
    const thickness = rng() < 0.12 ? 0.05 + rng() * 0.04 : 0.016 + rng() * 0.022
    const lift = rng() * 0.012
    const shade = 0.5 + rng() * 0.75
    shellGrid.insert(p, tiles.length)
    tiles.push({
      center: add(p, scale(normal, lift + thickness / 2)),
      quat: quatFromBasis(x, y, normal),
      width,
      height,
      thickness,
      kind: 'plate',
      float: 0,
      seed: rng(),
      uv: plateUv(pick(plates), width, height, rng),
      tint: [shade, shade, shade * (1 + (rng() - 0.5) * 0.06)],
    })
  }

  /** Lays one ring of plates; `cast` maps an angle to a surface point. */
  const layRow = (cast: (theta: number) => Vec3 | null, rowHeight: number, axis: Vec3) => {
    const start = rng() * Math.PI * 2
    const end = start + Math.PI * 2
    let theta = start
    while (theta < end - 0.01) {
      const probe = cast(theta)
      if (!probe) {
        theta += 0.06
        continue
      }
      const radius = Math.max(0.07, Math.hypot(probe[0] - axis[0], probe[2] - axis[2]))
      // Smaller plates over the face, where the features need the resolution.
      const front = Math.cos(theta) > 0.35 && probe[1] < 0.45 && probe[1] > -1.25
      const options = front ? [0.07, 0.09, 0.12, 0.16] : [0.1, 0.14, 0.2, 0.28, 0.38]
      let width = pick(options)
      let span = width / radius
      if (theta + span > end - 0.03 / radius) {
        span = end - theta
        width = span * radius
      }
      const p = cast(theta + span / 2)
      if (p) {
        const normal = headNormal(p)
        const around: Vec3 = [Math.cos(theta + span / 2), 0, -Math.sin(theta + span / 2)]
        // Rows are evenly spaced in height, so stretch plates where the surface leans.
        const lean = Math.max(0.42, Math.sqrt(Math.max(0, 1 - normal[1] * normal[1])))
        const gap = 0.007
        if (width > 0.03) addPlate(p, normal, around, width - gap, rowHeight / lean - gap)
      }
      theta += span
    }
  }

  // --- 1. Shell -------------------------------------------------------------
  // Cap: rings by latitude around the top of the skull.
  const capRadius = 0.92
  let phi = 0.07
  while (phi < Math.PI / 2) {
    const step = (0.085 + rng() * 0.04) / capRadius
    const mid = Math.min(Math.PI / 2, phi + step / 2)
    layRow(
      (theta) => {
        const direction: Vec3 = [
          Math.sin(mid) * Math.sin(theta),
          Math.cos(mid),
          Math.sin(mid) * Math.cos(theta),
        ]
        return castToSurface(add(CAP, scale(direction, 3)), scale(direction, -1), 3)
      },
      step * capRadius,
      CAP,
    )
    phi += step
  }
  // A single plate closes the crown.
  const crown = castToSurface([CAP[0], 3, CAP[2]], [0, -1, 0], 3)
  if (crown) addPlate(crown, headNormal(crown), [1, 0, 0], 0.15, 0.15)

  // Body: horizontal rings from the cap down to the shoulders.
  let y = CAP[1]
  while (y > BOTTOM) {
    const rowHeight = 0.08 + rng() * 0.04
    const mid = y - rowHeight / 2
    const axis: Vec3 = [0, mid, axisZ(mid)]
    layRow(
      (theta) => {
        const direction: Vec3 = [Math.sin(theta), 0, Math.cos(theta)]
        return castToSurface(add(axis, scale(direction, 3.2)), scale(direction, -1), 3.2)
      },
      rowHeight,
      axis,
    )
    y -= rowHeight
  }

  /** A surface point reached from a random direction, for scattering. */
  const scatter = (): { p: Vec3; normal: Vec3 } | null => {
    const u = rng() * 2 - 1
    const angle = rng() * Math.PI * 2
    const ring = Math.sqrt(1 - u * u)
    const direction: Vec3 = [ring * Math.sin(angle), u, ring * Math.cos(angle)]
    const target: Vec3 = [(rng() - 0.5) * 1.2, 1.1 - rng() * 3.8, (rng() - 0.5) * 1.2 - 0.1]
    const p = castToSurface(add(target, scale(direction, 3.6)), scale(direction, -1), 3.6)
    if (!p || p[1] < BOTTOM) return null
    return { p, normal: headNormal(p) }
  }

  /** True if `p` lies under an existing shell plate. */
  const covered = (p: Vec3) =>
    shellGrid.someNear(p, (index) => {
      const tile = tiles[index]
      if (!tile) return false
      const d = sub(p, tile.center)
      const [qx, qy, qz, qw] = tile.quat
      // Rotate `d` into the tile's frame (inverse quaternion).
      const tx = 2 * (-qy * d[2] + qz * d[1])
      const ty = 2 * (-qz * d[0] + qx * d[2])
      const tz = 2 * (-qx * d[1] + qy * d[0])
      const lx = d[0] + qw * tx + (-qy * tz + qz * ty)
      const ly = d[1] + qw * ty + (-qz * tx + qx * tz)
      const lz = d[2] + qw * tz + (-qx * ty + qy * tx)
      return (
        Math.abs(lx) < tile.width / 2 + 0.012 &&
        Math.abs(ly) < tile.height / 2 + 0.012 &&
        Math.abs(lz) < 0.09
      )
    })

  // Fill: rows leave gaps on near-horizontal surfaces (under the jaw, the shoulders).
  for (let i = 0; i < 9000; i++) {
    const hit = scatter()
    if (!hit || covered(hit.p)) continue
    const theta = Math.atan2(hit.p[0], hit.p[2])
    const side = 0.06 + rng() * 0.06
    addPlate(
      hit.p,
      hit.normal,
      [Math.cos(theta), 0, -Math.sin(theta)],
      side * (1 + rng() * 0.8),
      side,
    )
  }

  // --- 2. Cards ---------------------------------------------------------------
  const cardCentres: { p: Vec3; radius: number }[] = []
  const addCard = (
    p: Vec3,
    normal: Vec3,
    kind: 'paper' | 'screen',
    initialWidth: number,
    offset: number,
    float: number,
  ) => {
    let width = initialWidth
    const cell = pickCell(kind === 'paper' ? papers : screens)
    const theta = Math.atan2(p[0], p[2])
    const { x, y: up } = frame(normal, [Math.cos(theta), 0, -Math.sin(theta)])
    // A flat card cannot follow a curve: shrink it until the surface under it is nearly flat.
    const aspect = cell.h / cell.w
    const flatness = () =>
      Math.min(
        dot(normal, headNormal(add(p, scale(x, width / 2)))),
        dot(normal, headNormal(sub(p, scale(x, width / 2)))),
        dot(normal, headNormal(add(p, scale(up, (width * aspect) / 2)))),
        dot(normal, headNormal(sub(p, scale(up, (width * aspect) / 2)))),
      )
    const flatEnough = 0.9 - float * 0.5
    for (let i = 0; i < 4 && width > 0.075 && flatness() < flatEnough; i++) width *= 0.78
    // Too sharp a feature even for a small card (the nose, the ears): leave it to the plates.
    if (flatness() < flatEnough - 0.12) return false
    const height = width * aspect
    // Mostly square to the rows, a few knocked askew.
    const twist = (rng() - 0.5) * (rng() < 0.12 ? 0.3 : 0.07)
    const thickness = kind === 'paper' ? 0.006 : 0.014
    const shade = kind === 'paper' ? 0.7 + rng() * 0.3 : 1
    tiles.push({
      center: add(p, scale(normal, offset + thickness / 2)),
      quat: quatMultiply(quatFromAxisAngle(normal, twist), quatFromBasis(x, up, normal)),
      width,
      height,
      thickness,
      kind,
      float,
      seed: rng(),
      uv: cellUv(cell),
      tint: [shade, shade, shade],
    })
    return true
  }

  // Capped, so the band fills to overlapping while the rest of the head stays mostly plate.
  let paperCount = 0
  let screenCount = 0
  for (let i = 0; i < 40000 && (paperCount < PAPER_CARDS || screenCount < SCREEN_CARDS); i++) {
    const hit = scatter()
    if (!hit) continue
    const { p, normal } = hit
    if (p[1] < -2.2) continue
    const front = smoothstep(-0.15, 0.55, normal[2])
    // The band wanders slightly as it runs from the forehead down the neck.
    const centre = 0.07 * Math.sin(2.1 * p[1] + 0.6)
    const band = Math.exp(-((p[0] - centre) ** 2) / (2 * 0.2 ** 2)) * front
    const paper = rng() < band * 0.94 + 0.02
    if (paper ? paperCount >= PAPER_CARDS : screenCount >= SCREEN_CARDS) continue
    const density = paper ? 0.08 + 0.92 * band : 0.1 + 0.14 * front
    if (rng() > density) continue
    const width = paper ? 0.11 + rng() * 0.15 : 0.15 + rng() * 0.15
    // Dart throwing: cards may overlap, but not stack centre on centre.
    const radius = width * (paper ? 0.42 : 0.62)
    const crowded = cardCentres.some((c) => {
      const reach = (c.radius + radius) * (paper ? 0.62 : 0.95)
      const d = sub(c.p, p)
      return dot(d, d) < reach * reach
    })
    if (crowded) continue
    const offset = 0.025 + rng() * 0.055
    if (!addCard(p, normal, paper ? 'paper' : 'screen', width, offset, 0.1 + offset * 1.6)) continue
    cardCentres.push({ p, radius })
    if (paper) paperCount++
    else screenCount++
  }

  // --- 3. Floaters --------------------------------------------------------------
  let floaters = 0
  for (let i = 0; i < 1200 && floaters < 46; i++) {
    const hit = scatter()
    if (!hit) continue
    const { p, normal } = hit
    // Keep the face clear; let them gather around the back, the sides and the crown.
    if (normal[2] > 0.35 && p[1] < 0.7) continue
    if (rng() > 0.4) continue
    const offset = 0.22 + rng() * 0.5
    const kind = rng() < 0.55 ? 'paper' : 'screen'
    if (addCard(p, normal, kind, 0.1 + rng() * 0.13, offset, 0.55 + rng() * 0.45)) floaters++
  }

  // --- Dissolve the base: the bust thins out into loose tiles. -------------------
  const kept = tiles.filter((tile) => {
    const k = smoothstep(-1.9, BOTTOM, tile.center[1])
    if (k <= 0) return true
    if (rng() < k * 0.9) return false
    const outward = normalize([tile.center[0], -0.35, tile.center[2] - axisZ(tile.center[1])])
    tile.center = add(tile.center, scale(outward, k * k * (0.1 + rng() * 0.5)))
    tile.width *= 1 - 0.45 * k
    tile.height *= 1 - 0.45 * k
    tile.float = clamp(tile.float + k * 0.7, 0, 1)
    return true
  })

  const count = kept.length
  const layout = {
    count,
    center: new Float32Array(count * 3),
    quat: new Float32Array(count * 4),
    size: new Float32Array(count * 3),
    uv: new Float32Array(count * 4),
    params: new Float32Array(count * 4),
    tint: new Float32Array(count * 3),
  }
  kept.forEach((tile, i) => {
    layout.center.set(tile.center, i * 3)
    layout.quat.set(tile.quat, i * 4)
    layout.size.set([tile.width, tile.height, tile.thickness], i * 3)
    layout.uv.set(tile.uv, i * 4)
    layout.params.set([tile.seed, tile.float, KIND_INDEX[tile.kind], 0], i * 4)
    layout.tint.set(tile.tint, i * 3)
  })
  return layout
}
