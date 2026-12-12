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

export function headDistance(x: number, y: number, z: number): number {
  // The head is symmetric: fold onto the +X half so each side feature is evaluated once.
  const ax = Math.abs(x)

  // Skull, then the face mass hung off the front of it.
  let d = ellipsoid(ax, y, z, 0, 0.36, -0.12, 0.76, 0.86, 0.92)
  d = smin(d, ellipsoid(ax, y, z, 0, -0.42, 0.16, 0.655, 0.78, 0.66), 0.25)
  // Jaw angle, chin and cheekbones.
  d = smin(d, ellipsoid(ax, y, z, 0.44, -0.78, 0.1, 0.2, 0.2, 0.24), 0.22)
  d = smin(d, ellipsoid(ax, y, z, 0, -1.03, 0.57, 0.25, 0.19, 0.25), 0.16)
  d = smin(d, ellipsoid(ax, y, z, 0.45, -0.2, 0.46, 0.22, 0.18, 0.24), 0.22)
  // Brow ridge.
  d = smin(d, capsule(ax, y, z, 0.1, 0.17, 0.8, 0.48, 0.2, 0.57, 0.06, 0.05), 0.2)
  // Eye sockets, carved in softly, with a closed lid in each.
  d = smax(d, -ellipsoid(ax, y, z, 0.3, 0.02, 0.88, 0.2, 0.115, 0.15), 0.12)
  d = smin(d, ellipsoid(ax, y, z, 0.3, 0.0, 0.69, 0.14, 0.085, 0.1), 0.06)
  // Nose: bridge to tip, then the wings.
  d = smin(d, capsule(ax, y, z, 0, 0.14, 0.79, 0, -0.36, 1.01, 0.06, 0.11), 0.07)
  d = smin(d, ellipsoid(ax, y, z, 0.1, -0.4, 0.88, 0.085, 0.07, 0.1), 0.05)
  // Mouth: a soft ridge for the lips, a shallow groove under them.
  d = smin(d, capsule(ax, y, z, 0, -0.68, 0.81, 0.16, -0.68, 0.75, 0.07, 0.045), 0.09)
  d = smax(d, -ellipsoid(ax, y, z, 0, -0.85, 0.96, 0.2, 0.05, 0.1), 0.08)
  // Ears are separate hardware, but a low bump keeps the silhouette.
  d = smin(d, ellipsoid(ax, y, z, 0.765, -0.08, -0.05, 0.06, 0.25, 0.15), 0.06)

  // Neck, sloping out through the trapezius into the shoulders.
  d = smin(d, capsule(ax, y, z, 0, -0.75, -0.16, 0, -2.4, -0.3, 0.49, 0.53), 0.2)
  d = smin(d, ellipsoid(ax, y, z, 0, -2.2, -0.42, 0.95, 0.5, 0.5), 0.3)
  d = smin(d, ellipsoid(ax, y, z, 0, -2.58, -0.3, 1.75, 0.42, 0.62), 0.4)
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
