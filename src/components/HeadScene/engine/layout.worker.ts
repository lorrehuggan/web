import { buildHeadLayout } from './layout'

/**
 * Lays the head out off the main thread: it is a couple of hundred milliseconds of
 * ray casting, which would otherwise stall the page while the hero loads.
 */
const layout = buildHeadLayout()
self.postMessage(layout, {
  transfer: [
    layout.center.buffer,
    layout.quat.buffer,
    layout.size.buffer,
    layout.uv.buffer,
    layout.params.buffer,
    layout.tint.buffer,
  ],
})
