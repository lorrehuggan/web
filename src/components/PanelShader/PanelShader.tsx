import { useEffect, useRef, useState } from 'react'

import { createPanelShader } from './engine'

import styles from './PanelShader.module.css'

/**
 * The hero panel's gradient, in constant motion. Fills its positioned parent
 * with a canvas that fades in over the parent's CSS gradient once the first
 * frame is drawn, so the static gradient doubles as the server render, the
 * loading state and the fallback when WebGL is unavailable.
 *
 * With `prefers-reduced-motion` it draws a single still frame. Decorative:
 * hidden from assistive technology.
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

    const onMotionChange = () => shader.setStill(reduceMotion.matches)
    reduceMotion.addEventListener('change', onMotionChange)

    return () => {
      reduceMotion.removeEventListener('change', onMotionChange)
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
