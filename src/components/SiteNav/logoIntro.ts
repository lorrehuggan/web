import { LOGO_PATH } from './logoPath'

/**
 * The logomark's entrance: a dot that bursts into an ink splatter and settles
 * into the mark. Pure geometry, no DOM: `frame(u)` returns the body path and the
 * loose droplets at progress `u` in [0, 1].
 *
 * Every body point is a blend between its point on the starting dot and its
 * point on the final outline, and droplets land inside the outline, so no frame
 * reaches past the finished mark's bounds.
 */

type Pt = [number, number]

export interface Drop {
  x: number
  y: number
  r: number
}

export interface IntroFrame {
  /** Body outline: outer contour, plus the hole once it opens (wound for `nonzero`). */
  d: string
  drops: Drop[]
}

/** How long the entrance runs, in milliseconds. */
export const INTRO_DURATION = 300

const OUTER_POINTS = 168
const HOLE_POINTS = 84
const DOT_RADIUS = 34
const SEED = 0x5eed

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
/** Progress through the window [a, b], clamped to [0, 1]. */
const span = (u: number, a: number, b: number) => clamp01((u - a) / (b - a))
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** `arr[i]`, wrapping around both ends; for closed loops of points. */
function ring<T>(arr: readonly T[], i: number): T {
  const v = arr[((i % arr.length) + arr.length) % arr.length]
  if (v === undefined) throw new RangeError('empty contour')
  return v
}

function mulberry32(seed: number) {
  let s = seed
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Flattens an absolute M/C/Z path into one dense polyline per subpath. */
function flatten(d: string): Pt[][] {
  const tokens = d.match(/[MCZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []
  const contours: Pt[][] = []
  let current: Pt[] = []
  let i = 0
  const num = () => Number(tokens[i++])
  while (i < tokens.length) {
    const cmd = tokens[i++]
    if (cmd === 'M') {
      current = [[num(), num()]]
      contours.push(current)
    } else if (cmd === 'C') {
      const [x0, y0] = ring(current, -1)
      const x1 = num(),
        y1 = num(),
        x2 = num(),
        y2 = num(),
        x3 = num(),
        y3 = num()
      for (let s = 1; s <= 8; s++) {
        const t = s / 8
        const m = 1 - t
        current.push([
          m * m * m * x0 + 3 * m * m * t * x1 + 3 * m * t * t * x2 + t * t * t * x3,
          m * m * m * y0 + 3 * m * m * t * y1 + 3 * m * t * t * y2 + t * t * t * y3,
        ])
      }
    }
  }
  return contours
}

/** `n` points evenly spaced by arc length around a closed polyline. */
function resample(poly: Pt[], n: number): Pt[] {
  // lengths[i]: arc length from poly[0] to poly[i]; the last entry closes the loop.
  const lengths = [0]
  for (let i = 1; i <= poly.length; i++) {
    const [ax, ay] = ring(poly, i - 1)
    const [bx, by] = ring(poly, i)
    lengths.push(ring(lengths, -1) + Math.hypot(bx - ax, by - ay))
  }
  const total = ring(lengths, -1)
  const out: Pt[] = []
  let seg = 1
  for (let k = 0; k < n; k++) {
    const target = (k / n) * total
    while (ring(lengths, seg) < target) seg++
    const from = ring(lengths, seg - 1)
    const t = (target - from) / (ring(lengths, seg) - from || 1)
    const [ax, ay] = ring(poly, seg - 1)
    const [bx, by] = ring(poly, seg)
    out.push([lerp(ax, bx, t), lerp(ay, by, t)])
  }
  return out
}

function signedArea(poly: Pt[]) {
  let a = 0
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = ring(poly, i)
    const [bx, by] = ring(poly, i + 1)
    a += ax * by - bx * ay
  }
  return a / 2
}

function centroid(poly: Pt[]): Pt {
  let x = 0
  let y = 0
  for (const [px, py] of poly) {
    x += px
    y += py
  }
  return [x / poly.length, y / poly.length]
}

/** Rounds a coordinate to one decimal place for the path string. */
const f = (v: number) => Math.round(v * 10) / 10

/** A closed Catmull-Rom spline through `pts`, as SVG path commands. */
function smoothClosed(pts: Pt[]): string {
  const n = pts.length
  const [x0, y0] = ring(pts, 0)
  let d = `M${f(x0)} ${f(y0)}`
  for (let i = 0; i < n; i++) {
    const p0 = ring(pts, i - 1)
    const p1 = ring(pts, i)
    const p2 = ring(pts, i + 1)
    const p3 = ring(pts, i + 2)
    d +=
      `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ` +
      `${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`
  }
  return `${d}Z`
}

interface Spike {
  at: number
  width: number
  height: number
  delay: number
}

interface DropPlan {
  from: Pt
  to: Pt
  r: number
  launch: number
}

function build() {
  const rand = mulberry32(SEED)
  const contours = flatten(LOGO_PATH)
  const outerAt = contours[0] && contours[1] && contours[0].length < contours[1].length ? 1 : 0
  const outer = resample(ring(contours, outerAt), OUTER_POINTS)
  let hole = resample(ring(contours, outerAt + 1), HOLE_POINTS)
  // Wind the hole against the outer contour so `nonzero` cuts it out even
  // when a mid-morph outline folds over itself.
  if (Math.sign(signedArea(hole)) === Math.sign(signedArea(outer))) {
    const forward = hole
    hole = forward.map((_, i) => ring(forward, -1 - i))
  }

  const xs = outer.map(([x]) => x)
  const ys = outer.map(([, y]) => y)
  const center: Pt = [
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...ys) + Math.max(...ys)) / 2,
  ]
  const holeCenter = centroid(hole)

  // The dot, sampled in the outline's winding direction starting level with its first point.
  const dir = Math.sign(signedArea(outer))
  const [firstX, firstY] = ring(outer, 0)
  const start = Math.atan2(firstY - center[1], firstX - center[0])
  const dot: Pt[] = outer.map((_, i) => {
    const a = start + (dir * 2 * Math.PI * i) / OUTER_POINTS
    return [center[0] + DOT_RADIUS * Math.cos(a), center[1] + DOT_RADIUS * Math.sin(a)]
  })

  // Arms of the splatter: narrow bumps around the outline that race to the edge.
  const spikes: Spike[] = Array.from({ length: 9 }, (_, k) => ({
    at: Math.floor(((k + rand() * 0.6) / 9) * OUTER_POINTS),
    width: 3 + rand() * 3.5,
    height: 0.55 + rand() * 0.4,
    delay: rand() * 0.08,
  }))

  // Loose droplets thrown from the dot; each lands just inside the outline,
  // most of them at the tip of an arm.
  const drops: DropPlan[] = spikes
    .filter((_, k) => k % 3 !== 1)
    .map((spike, k) => {
      const at = k % 2 === 0 ? spike.at : (spike.at + 9) % OUTER_POINTS
      const [px, py] = ring(outer, at)
      const r = 12 + rand() * 18
      const dx = center[0] - px
      const dy = center[1] - py
      const len = Math.hypot(dx, dy) || 1
      const inset = r + 6
      return {
        from: center,
        to: [px + (dx / len) * inset, py + (dy / len) * inset],
        r,
        launch: 0.1 + rand() * 0.1,
      }
    })

  const phaseA = rand() * Math.PI * 2
  const phaseB = rand() * Math.PI * 2
  const phaseC = rand() * Math.PI * 2

  function frame(u: number): IntroFrame {
    // Dot appears, holds, then bursts.
    const dotScale = easeOutCubic(span(u, 0, 0.08))
    const morph = easeInOutCubic(span(u, 0.1, 0.9))
    const wobbleAmp = 0.28 * (1 - morph) * span(u, 0.1, 0.2)

    const body = outer.map(([px, py], i): Pt => {
      const [dx, dy] = ring(dot, i)
      const bx = center[0] + (lerp(dx, px, morph) - center[0]) * dotScale
      const by = center[1] + (lerp(dy, py, morph) - center[1]) * dotScale

      let pull = 0
      for (const s of spikes) {
        let dist = Math.abs(i - s.at)
        dist = Math.min(dist, OUTER_POINTS - dist)
        const grow = easeOutCubic(span(u, 0.1 + s.delay, 0.32 + s.delay))
        pull += s.height * grow * Math.exp(-((dist / s.width) ** 2))
      }
      const t = (i / OUTER_POINTS) * Math.PI * 2
      pull +=
        wobbleAmp *
        (0.5 +
          0.5 *
            (Math.sin(3 * t + phaseA + u * 9) * 0.5 +
              Math.sin(5 * t + phaseB - u * 7) * 0.3 +
              Math.sin(8 * t + phaseC + u * 5) * 0.2))
      pull = clamp01(pull)

      return [bx + (px - bx) * pull, by + (py - by) * pull]
    })

    let d = smoothClosed(body)
    const open = easeOutCubic(span(u, 0.7, 1))
    if (open > 0) {
      d += smoothClosed(
        hole.map(([qx, qy]): Pt => [
          holeCenter[0] + (qx - holeCenter[0]) * open,
          holeCenter[1] + (qy - holeCenter[1]) * open,
        ]),
      )
    }

    return {
      d,
      drops: drops.map(({ from, to, r, launch }) => {
        const fly = easeOutCubic(span(u, launch, launch + 0.22))
        const sink = 1 - easeInOutCubic(span(u, 0.62, 0.85))
        return {
          x: lerp(from[0], to[0], fly),
          y: lerp(from[1], to[1], fly),
          r: fly > 0 ? r * lerp(0.4, 1, fly) * sink : 0,
        }
      }),
    }
  }

  return { dropCount: drops.length, frame }
}

let intro: ReturnType<typeof build> | undefined

/** The entrance's frames, built on first use. */
export function getLogoIntro() {
  intro ??= build()
  return intro
}
