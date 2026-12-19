import { useEffect, useRef, useState } from 'react'

import { createPanelShader } from './engine'

import styles from './PanelShader.module.css'

/**
 * The hero panel's gradient, in constant motion. Fills its positioned parent
 * with a canvas that fades in over the parent's CSS gradient once the first
 * frame is drawn, so the static gradient doubles as the server render, the
 * loading state and the fallback when WebGL is unavailable.
 *
 * Pressing it drops a ripple into the satin; holding pinches the cloth up
 * under the pointer (and drags it around), and letting go snaps it back with
 * a larger ripple. Touch scrolls still pass through vertically.
 *
 * With `prefers-reduced-motion` it draws a single still frame and does not
 * respond to the pointer. Decorative: hidden from assistive technology.
 */
export function PanelShader() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return undefined

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const shader = createPanelShader(canvas, {
      still: reduceMotion.matches,
      onFirstFrame: () => setReady(true),
    })
    if (!shader) return undefined

    const syncInteractive = () => {
      if (reduceMotion.matches) delete canvas.dataset.interactive
      else canvas.dataset.interactive = ''
    }
    syncInteractive()

    let pointer: number | null = null
    const at = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect()
      return [
        (event.clientX - box.left) / Math.max(1, box.width),
        (event.clientY - box.top) / Math.max(1, box.height),
      ] as const
    }
    const end = (event: PointerEvent, cancelled: boolean) => {
      if (event.pointerId !== pointer) return
      pointer = null
      delete canvas.dataset.held
      if (cancelled) shader.cancel()
      else shader.release()
    }

    const onPointerDown = (event: PointerEvent) => {
      if (pointer !== null || event.button !== 0 || reduceMotion.matches) return
      pointer = event.pointerId
      canvas.setPointerCapture(event.pointerId)
      canvas.dataset.held = ''
      shader.press(...at(event))
    }
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerId === pointer) shader.drag(...at(event))
    }
    const onPointerUp = (event: PointerEvent) => end(event, false)
    const onPointerCancel = (event: PointerEvent) => end(event, true)
    // A long press on touch would open the context menu over the pinch.
    const onContextMenu = (event: Event) => {
      if (pointer !== null) event.preventDefault()
    }

    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointermove', onPointerMove)
    canvas.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('pointercancel', onPointerCancel)
    canvas.addEventListener('contextmenu', onContextMenu)

    const onMotionChange = () => {
      shader.setStill(reduceMotion.matches)
      syncInteractive()
    }
    reduceMotion.addEventListener('change', onMotionChange)

    return () => {
      reduceMotion.removeEventListener('change', onMotionChange)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerCancel)
      canvas.removeEventListener('contextmenu', onContextMenu)
      shader.destroy()
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      className={styles.canvas}
      data-ready={ready || undefined}
      aria-hidden="true"
    />
  )
}
