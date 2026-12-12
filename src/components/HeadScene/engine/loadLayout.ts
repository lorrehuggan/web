import type { HeadLayout } from './layout'
// Vite turns this into the bundled worker's URL; the linter cannot see that virtual module's export.
// oxlint-disable-next-line import/default
import workerUrl from './layout.worker?worker&url'

/**
 * Where every tile of the head sits, worked out once and then kept.
 *
 * - The first visit lays the head out in a worker: a couple of hundred
 *   milliseconds of ray casting that would otherwise stall the page. The shell
 *   starts this alongside the import of the scene's code, so it runs while that
 *   code downloads and the renderer is set up.
 * - The result is kept in Cache Storage, so later visits read it back in a few
 *   milliseconds instead. It is keyed by the worker's URL, which carries a hash
 *   of the layout code in a build: change the code and the old layout is
 *   dropped. In development, where that URL never changes, nothing is kept.
 * - Without workers, the layout runs on the main thread; its code is a separate
 *   chunk that is only downloaded then.
 */

const CACHE = 'head-layout'
/** The bundled worker's URL; in a build its name carries a hash of the layout code. */
const workerHref = () => new URL(workerUrl, location.href).href

/** The layout's arrays in storage order; each holds `count` times its width. */
const FIELDS = [
  ['center', 3],
  ['quat', 4],
  ['size', 3],
  ['uv', 4],
  ['params', 4],
  ['tint', 3],
] as const satisfies readonly (readonly [keyof Omit<HeadLayout, 'count'>, number])[]
const FLOATS_PER_TILE = FIELDS.reduce((sum, [, width]) => sum + width, 0)

/** Count, then each array's raw float32 bytes: exact, so the head comes back bit for bit. */
function encode(layout: HeadLayout): ArrayBuffer {
  const out = new Float32Array(1 + layout.count * FLOATS_PER_TILE)
  out[0] = layout.count
  let at = 1
  for (const [field] of FIELDS) {
    out.set(layout[field], at)
    at += layout[field].length
  }
  return out.buffer
}

function decode(buffer: ArrayBuffer): HeadLayout | null {
  const all = new Float32Array(buffer)
  const count = all[0] ?? 0
  if (!Number.isInteger(count) || count <= 0 || all.length !== 1 + count * FLOATS_PER_TILE) {
    return null
  }
  let at = 1
  const take = (width: number) => all.slice(at, (at += count * width))
  const [center, quat, size, uv, params, tint] = FIELDS.map(([, width]) => take(width))
  if (!center || !quat || !size || !uv || !params || !tint) return null
  return { count, center, quat, size, uv, params, tint }
}

/** Cache Storage, where it is allowed (a secure context, not blocked) and worth it (a build). */
async function openCache(): Promise<Cache | null> {
  if (import.meta.env.DEV || typeof caches === 'undefined') return null
  try {
    return await caches.open(CACHE)
  } catch {
    return null
  }
}

async function readKept(cache: Cache): Promise<HeadLayout | null> {
  try {
    const kept = await cache.match(workerHref())
    return kept ? decode(await kept.arrayBuffer()) : null
  } catch {
    return null
  }
}

/** Keeps this layout, and drops any left by earlier versions of the code. */
async function keep(cache: Cache, layout: HeadLayout) {
  try {
    const current = workerHref()
    const stale = (await cache.keys()).filter((request) => request.url !== current)
    await Promise.all(stale.map((request) => cache.delete(request)))
    await cache.put(current, new Response(encode(layout)))
  } catch {
    // Out of quota or blocked: it is only a shortcut for next time.
  }
}

const onMainThread = () => import('./layout').then(({ buildHeadLayout }) => buildHeadLayout())

function compute(): Promise<HeadLayout> {
  return new Promise((resolve, reject) => {
    const fallBack = () => onMainThread().then(resolve, reject)
    try {
      const worker = new Worker(workerUrl, { type: 'module' })
      worker.addEventListener('message', (event: MessageEvent<HeadLayout>) => {
        worker.terminate()
        resolve(event.data)
      })
      worker.addEventListener('error', () => {
        worker.terminate()
        void fallBack()
      })
    } catch {
      void fallBack()
    }
  })
}

export async function loadHeadLayout(): Promise<HeadLayout> {
  const cache = await openCache()
  const kept = cache && (await readKept(cache))
  if (kept) return kept
  const layout = await compute()
  // Stored from a copy, after the scene has the layout: never in its way.
  if (cache) void keep(cache, layout)
  return layout
}
