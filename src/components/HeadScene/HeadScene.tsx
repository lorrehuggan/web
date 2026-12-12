import type { MotionValue } from 'motion/react'
import { type CSSProperties, useEffect, useRef, useState } from 'react'

import type { Palette } from './engine/atlas'
import type { HeadSceneHandle, SceneFrame } from './engine/createHeadScene'
import { loadHeadLayout } from './engine/loadLayout'

import styles from './HeadScene.module.css'

/**
 * The hero's 3D scene: a head built from plates, paper and screens that turns
 * to follow the pointer, in front of a black hole. This component is only the
 * shell; the Three.js scene lives in `engine/` and is loaded on demand, so it
 * never blocks the hero copy.
 *
 * - With `dive`, scroll progress flies the camera through the head and into
 *   the hole; with `reveal`, a transparent hole then opens in its shadow so
 *   whatever is laid out behind the scene shows through.
 * - `prefers-reduced-motion`, or no WebGL2: a still image of the head instead.
 *   Nothing 3D is downloaded.
 * - Everything drawn here is decorative and hidden from assistive technology.
 */

export type { SceneFrame } from './engine/createHeadScene'

export interface HeadSceneProps {
  /** Labels for the drafting callouts around the head. */
  readonly callouts: readonly string[]
  /** Statements set large on the head's paper cards. */
  readonly notes: readonly string[]
  /** Pointer follow, hover lift and click-and-hold. Defaults to true. */
  readonly interactive?: boolean
  /** Scroll progress 0–1 that drives the dive. */
  readonly dive?: MotionValue<number>
  /**
   * 0–1 opening of the transparent hole in the black hole's shadow; 1 = the
   * hole reaches the scene's corners and rendering stops.
   */
  readonly reveal?: MotionValue<number>
  /** Where the head sits at rest; it re-centres on the whole scene as the dive takes over. */
  readonly frame?: SceneFrame
  readonly className?: string
}

const FULL_FRAME: SceneFrame = { x: 0, y: 0, width: 1, height: 1 }

function supportsWebgl2() {
  const probe = document.createElement('canvas').getContext('webgl2')
  probe?.getExtension('WEBGL_lose_context')?.loseContext()
  return !!probe
}

/** Reads the palette and type from the page's design tokens. */
function readTokens(root: HTMLElement) {
  const computed = getComputedStyle(root)
  const token = (name: string, fallback: string) =>
    computed.getPropertyValue(name).trim() || fallback
  const palette: Palette = {
    paper: token('--paper', '#f1eee7'),
    paperDeep: token('--paper-deep', '#e7e3da'),
    ink: token('--ink', '#232323'),
    inkDeep: token('--ink-deep', '#1a1a1a'),
    white: token('--white', '#fff'),
    stone: token('--stone-600', '#5b5a56'),
    signal: token('--signal', '#a5a0f0'),
    tan: token('--tan', '#d6a878'),
    sky: token('--sky', '#9fb6d6'),
  }
  return {
    palette,
    mono: token('--font-mono', 'monospace'),
    sans: token('--font-sans', 'sans-serif'),
  }
}

export function HeadScene({
  callouts,
  notes,
  interactive = true,
  dive,
  reveal,
  frame,
  className,
}: HeadSceneProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const handleRef = useRef<HeadSceneHandle | null>(null)
  const [generation, setGeneration] = useState(0)

  // Props read every frame live in refs, so changing them never rebuilds the scene.
  const diveRef = useRef(dive)
  const revealRef = useRef(reveal)
  const frameRef = useRef(frame ?? FULL_FRAME)
  const interactiveRef = useRef(interactive)
  useEffect(() => {
    diveRef.current = dive
    revealRef.current = reveal
    frameRef.current = frame ?? FULL_FRAME
    interactiveRef.current = interactive
  })

  // While the hole is open the canvas paints the backdrop itself, so the root's
  // own background has to go; and a parked scene wakes when the hole closes.
  useEffect(() => {
    const sync = (value: number) => {
      rootRef.current?.toggleAttribute('data-lit', value > 0)
      handleRef.current?.wake()
    }
    sync(reveal?.get() ?? 0)
    return reveal?.on('change', sync)
  }, [reveal])

  useEffect(() => {
    const root = rootRef.current
    const canvas = canvasRef.current
    if (!root || !canvas) return undefined

    // Bumped when a lost WebGL context is restored, which rebuilds the scene.
    root.dataset.generation = String(generation)

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    // Each start supersedes the one before it; a scene that finishes loading late is dropped.
    let run = 0

    const start = async () => {
      const current = ++run
      handleRef.current?.dispose()
      handleRef.current = null
      delete root.dataset.ready
      if (reduced.matches || !supportsWebgl2()) {
        root.dataset.still = 'true'
        return
      }
      delete root.dataset.still
      try {
        // The head is laid out in a worker while the scene's code downloads.
        const layout = loadHeadLayout()
        // Handled where it is awaited; this keeps an early failure from being reported as unhandled.
        layout.catch(() => {})
        const { createHeadScene } = await import('./engine/createHeadScene')
        if (current !== run) return
        const handle = await createHeadScene({
          root,
          canvas,
          layout,
          callouts,
          notes,
          ...readTokens(root),
          getDive: () => diveRef.current?.get() ?? 0,
          getReveal: () => revealRef.current?.get() ?? 0,
          getFrame: () => frameRef.current,
          isInteractive: () => interactiveRef.current,
          onReady: () => {
            root.dataset.ready = 'true'
          },
          onContextRestored: () => setGeneration((g) => g + 1),
        })
        if (current === run) handleRef.current = handle
        else handle.dispose()
      } catch (error) {
        // A driver that advertises WebGL2 but cannot build the scene: show the still.
        console.error('HeadScene: falling back to the still image.', error)
        if (current === run) root.dataset.still = 'true'
      }
    }
    const restart = () => void start()

    void start()
    reduced.addEventListener('change', restart)
    return () => {
      run++
      reduced.removeEventListener('change', restart)
      handleRef.current?.dispose()
      handleRef.current = null
      delete root.dataset.ready
    }
  }, [callouts, notes, generation])

  const rest = frame ?? FULL_FRAME
  const stillStyle: CSSProperties = {
    left: `${rest.x * 100}%`,
    top: `${rest.y * 100}%`,
    width: `${rest.width * 100}%`,
    height: `${rest.height * 100}%`,
  }

  return (
    <div ref={rootRef} className={className ? `${styles.root} ${className}` : styles.root}>
      <div className={styles.still} style={stillStyle} aria-hidden="true" />
      <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
    </div>
  )
}
