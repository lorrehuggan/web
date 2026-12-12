import { normalize, type Vec3 } from './math'

/**
 * The bust as a signed distance field: negative inside, positive outside.
 * Nothing is loaded; the head is a handful of blended ellipsoids and capsules.
 *
 * Space: +Y up, +Z out of the face, X to the head's left. The crown sits near
 * y = 1.22, the chin near y = -1.2, and the shoulders start around y = -2.1.
 */

/** Polynomial smooth minimum: blends two distances over a width of `k`. */
const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k)

/** Approximate distance to an ellipsoid at `(cx, cy, cz)` with radii `(rx, ry, rz)`. */
function ellipsoid(
  x: number,
  y: number,
  z: number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
) {
  const px = x - cx
  const py = y - cy
  const pz = z - cz
  // (Math.sqrt rather than Math.hypot: this runs millions of times while the head is laid out.)
  const ux = px / rx
  const uy = py / ry
  const uz = pz / rz
  const k0 = Math.sqrt(ux * ux + uy * uy + uz * uz)
  const vx = ux / rx
  const vy = uy / ry
  const vz = uz / rz
  const k1 = Math.sqrt(vx * vx + vy * vy + vz * vz)
  return k1 > 0 ? (k0 * (k0 - 1)) / k1 : -Math.min(rx, ry, rz)
}

/** Distance to a capsule from `a` to `b` whose radius goes from `ra` to `rb`. */
function capsule(
  x: number,
  y: number,
  z: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  ra: number,
  rb: number,
) {
  const pax = x - ax
  const pay = y - ay
  const paz = z - az
  const bax = bx - ax
  const bay = by - ay
  const baz = bz - az
  const h = Math.min(
    1,
    Math.max(0, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz)),
  )
  const dx = pax - bax * h
  const dy = pay - bay * h
  const dz = paz - baz * h
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * h)
}

/**
 * How the bust is put together, in order. Each part is blended into the
 * distance so far over a width of `k`: an add unions it in, a carve cuts it out.
 * Side features are given for the +X half only; the field is folded on X.
 *
 * Each part also carries a bound, for skipping it where it is too far away to
 * matter. A blend over `k` leaves the distance exactly as it was once the part
 * is `k` further away than the surface so far, so a part provably beyond that
 * is never evaluated and the field comes out bit for bit the same, only faster:
 *
 * - Ellipsoid: with `s = |(p - centre) / radii|`, outside it (s ≥ 1) the
 *   approximation is at least `(s - 1) * small`, `small` being its smallest radius.
 * - Capsule: at least `|p - middle| - reach`, `reach` being half its length
 *   plus its larger radius.
 *
 * Packed flat into one array, `STRIDE` numbers a part, because this runs
 * millions of times while the head is laid out.
 */
const ADD = 0
const CARVE = 1
const ADD_CAPSULE = 2

/**
 * Per part: op, k, the shape's numbers (ellipsoid: centre, radii, 2 spare;
 * capsule: end a, end b, radius at a, radius at b), the bound's centre, then
 * for an ellipsoid 1 / radius² per axis and `small`, for a capsule `reach`.
 */
const STRIDE = 17

const parts: number[] = []

function ellipsoidPart(
  op: typeof ADD | typeof CARVE,
  k: number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
) {
  parts.push(op, k, cx, cy, cz, rx, ry, rz, 0, 0, cx, cy, cz)
  parts.push(1 / (rx * rx), 1 / (ry * ry), 1 / (rz * rz), Math.min(rx, ry, rz))
}

function capsulePart(
  k: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  ra: number,
  rb: number,
) {
  const reach = Math.hypot(bx - ax, by - ay, bz - az) / 2 + Math.max(ra, rb)
  parts.push(ADD_CAPSULE, k, ax, ay, az, bx, by, bz, ra, rb)
  parts.push((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, reach, 0, 0, 0)
}

// The face mass hung off the front of the skull.
ellipsoidPart(ADD, 0.25, 0, -0.42, 0.16, 0.655, 0.78, 0.66)
// Jaw angle, chin and cheekbones.
ellipsoidPart(ADD, 0.22, 0.44, -0.78, 0.1, 0.2, 0.2, 0.24)
ellipsoidPart(ADD, 0.16, 0, -1.03, 0.57, 0.25, 0.19, 0.25)
ellipsoidPart(ADD, 0.22, 0.45, -0.2, 0.46, 0.22, 0.18, 0.24)
// Brow ridge.
capsulePart(0.2, 0.1, 0.17, 0.8, 0.48, 0.2, 0.57, 0.06, 0.05)
// Eye sockets, carved in softly, with a closed lid in each.
ellipsoidPart(CARVE, 0.12, 0.3, 0.02, 0.88, 0.2, 0.115, 0.15)
ellipsoidPart(ADD, 0.06, 0.3, 0.0, 0.69, 0.14, 0.085, 0.1)
// Nose: bridge to tip, then the wings.
capsulePart(0.07, 0, 0.14, 0.79, 0, -0.36, 1.01, 0.06, 0.11)
ellipsoidPart(ADD, 0.05, 0.1, -0.4, 0.88, 0.085, 0.07, 0.1)
// Mouth: a soft ridge for the lips, a shallow groove under them.
capsulePart(0.09, 0, -0.68, 0.81, 0.16, -0.68, 0.75, 0.07, 0.045)
ellipsoidPart(CARVE, 0.08, 0, -0.85, 0.96, 0.2, 0.05, 0.1)
// Ears are separate hardware, but a low bump keeps the silhouette.
ellipsoidPart(ADD, 0.06, 0.765, -0.08, -0.05, 0.06, 0.25, 0.15)
// Neck, sloping out through the trapezius into the shoulders.
capsulePart(0.2, 0, -0.75, -0.16, 0, -2.4, -0.3, 0.49, 0.53)
ellipsoidPart(ADD, 0.3, 0, -2.2, -0.42, 0.95, 0.5, 0.5)
ellipsoidPart(ADD, 0.4, 0, -2.58, -0.3, 1.75, 0.42, 0.62)

const PARTS = Float64Array.from(parts)

/** Slack on the skip test, far above any rounding in the distances. */
const SKIP_MARGIN = 1e-6

export function headDistance(x: number, y: number, z: number): number {
  // The head is symmetric: fold onto the +X half so each side feature is evaluated once.
  const ax = Math.abs(x)
  const P = PARTS
  // (Every read below is in bounds; `?? 0` only satisfies the type checker.)
  // The skull, which every other part is blended into.
  let d = ellipsoid(ax, y, z, 0, 0.36, -0.12, 0.76, 0.86, 0.92)
  for (let o = 0; o < P.length; o += STRIDE) {
    const op = P[o] ?? 0
    const k = P[o + 1] ?? 0
    // How far away the part has to be to leave d exactly as it is.
    const need = (op === CARVE ? k - d : d + k) + SKIP_MARGIN
    const dx = ax - (P[o + 10] ?? 0)
    const dy = y - (P[o + 11] ?? 0)
    const dz = z - (P[o + 12] ?? 0)
    if (op === ADD_CAPSULE) {
      const reach = (P[o + 13] ?? 0) + need
      if (reach <= 0 || dx * dx + dy * dy + dz * dz >= reach * reach) continue
      const value = capsule(
        ax,
        y,
        z,
        P[o + 2] ?? 0,
        P[o + 3] ?? 0,
        P[o + 4] ?? 0,
        P[o + 5] ?? 0,
        P[o + 6] ?? 0,
        P[o + 7] ?? 0,
        P[o + 8] ?? 0,
        P[o + 9] ?? 0,
      )
      d = smin(d, value, k)
      continue
    }
    const s = 1 + Math.max(0, need) / (P[o + 16] ?? 1)
    const scaled =
      dx * dx * (P[o + 13] ?? 0) + dy * dy * (P[o + 14] ?? 0) + dz * dz * (P[o + 15] ?? 0)
    if (scaled >= s * s) continue
    const value = ellipsoid(
      ax,
      y,
      z,
      P[o + 2] ?? 0,
      P[o + 3] ?? 0,
      P[o + 4] ?? 0,
      P[o + 5] ?? 0,
      P[o + 6] ?? 0,
      P[o + 7] ?? 0,
    )
    d = op === CARVE ? smax(d, -value, k) : smin(d, value, k)
  }
  return d
}

/** Outward unit normal of the field at a point (central differences). */
export function headNormal(p: Vec3): Vec3 {
  const e = 0.004
  const [x, y, z] = p
  return normalize([
    headDistance(x + e, y, z) - headDistance(x - e, y, z),
    headDistance(x, y + e, z) - headDistance(x, y - e, z),
    headDistance(x, y, z + e) - headDistance(x, y, z - e),
  ])
}

/**
 * Sphere-traces from `origin` along the unit `direction` and returns the first
 * point on the surface, or `null` if the ray misses within `maxDistance`.
 */
export function castToSurface(origin: Vec3, direction: Vec3, maxDistance: number): Vec3 | null {
  let t = 0
  for (let i = 0; i < 96; i++) {
    const x = origin[0] + direction[0] * t
    const y = origin[1] + direction[1] * t
    const z = origin[2] + direction[2] * t
    const d = headDistance(x, y, z)
    if (d < 0.0015) return [x, y, z]
    // The blended field overestimates slightly near seams; step a little short.
    t += d * 0.8
    if (t > maxDistance) return null
  }
  return null
}
