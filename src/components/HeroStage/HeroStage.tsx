import { motion, useMotionValue, useScroll, useTransform } from 'motion/react'
import { type ReactNode, useEffect, useRef, useState } from 'react'

import { type SpiralColours, type SpiralFrame, SpiralScene } from '../SpiralScene/SpiralScene'

import styles from './HeroStage.module.css'

/**
 * Sticky hero with a scroll "dive". Copy sits on the left, the spiral panel
 * on the right. The scene canvas spans the whole stage (2× the panel width,
 * right-aligned) and is clipped to the panel; as you scroll, the clip opens
 * left over the copy, the copy fades, and the scene zooms and twists into the
 * vortex. With `prefers-reduced-motion` the stage is a plain, static hero.
 *
 * Hand-off: if the next sibling has `data-dive-arrival`, the track's negative
 * margin (CSS, ≥64rem) slides it up underneath the pinned stage, where it holds
 * pinned too. Once its top reaches the viewport (`arrival`), a transparent hole
 * opens in the vortex and grows to the corners, revealing it; its
 * `[data-dive-scale]` elements grow from 0.5 to 1 in step. Both pins release
 * on the same scroll pixel. Without such a sibling (or below 64rem) the hole
 * still opens, onto the page background, from `DEFAULT_ARRIVAL`.
 */

export interface HeroStageProps {
  /** Left column content (eyebrow, heading, CTAs). */
  readonly copy: ReactNode
  readonly phrase: string
  readonly cue: string
  /** Id of the heading inside `copy`, for the section's accessible name. */
  readonly labelledBy?: string
  readonly colours?: Partial<SpiralColours>
  readonly ringCount?: number
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** Dive progress at which the hole covers the whole stage. */
const HOLE_FULL = 0.94
/** Where the hole starts opening when no section is waiting underneath. */
const DEFAULT_ARRIVAL = 0.4

interface DiveMetrics {
  /** Scroll px the stage stays pinned for (0: no dive, e.g. reduced motion). */
  distance: number
  /** Dive progress at which the next section's top reaches the viewport. */
  arrival: number
  /** The section held underneath the stage, when the overlap CSS is active. */
  next: HTMLElement | null
  scaled: readonly HTMLElement[]
}

interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

export function HeroStage({ copy, phrase, cue, labelledBy, colours, ringCount }: HeroStageProps) {
  const trackRef = useRef<HTMLElement>(null)
  const stickyRef = useRef<HTMLDivElement>(null)
  const cellRef = useRef<HTMLDivElement>(null)
  const copyRef = useRef<HTMLDivElement>(null)
  const insetsRef = useRef<Insets | null>(null)
  const reducedRef = useRef(false)
  const metricsRef = useRef<DiveMetrics>({ distance: 0, arrival: 1, next: null, scaled: [] })
  const [frame, setFrame] = useState<SpiralFrame | undefined>(undefined)

  const { scrollYProgress } = useScroll({ target: trackRef, offset: ['start start', 'end end'] })
  const takeover = useMotionValue(0)
  const reveal = useMotionValue(0)
  const clipPath = useMotionValue('inset(0 0 0 50%)')
  const copyOpacity = useTransform(takeover, (t) => Math.max(0, 1 - 1.5 * t))

  useEffect(() => {
    const track = trackRef.current
    const sticky = stickyRef.current
    const cell = cellRef.current
    if (!track || !sticky || !cell) return undefined
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let lit = false
    let hidden = false
    let scale = ''

    const update = () => {
      const p = scrollYProgress.get()
      const m = metricsRef.current
      const still = reducedRef.current || m.distance <= 0
      const t = still ? 0 : smoothstep(0.02, 0.3, p)
      takeover.set(t)
      const i = insetsRef.current
      if (i) {
        const k = 1 - t
        clipPath.set(`inset(${i.top * k}px ${i.right * k}px ${i.bottom * k}px ${i.left * k}px)`)
      }
      // Once the copy is covered, take it out of the tab order too.
      copyRef.current?.toggleAttribute('inert', t > 0.95)

      // Hole: 0 at arrival → 1 (corners cleared) at HOLE_FULL.
      const start = m.next ? m.arrival : DEFAULT_ARRIVAL
      const f = still ? 0 : clamp01((p - start) / (HOLE_FULL - start)) ** 1.6
      reveal.set(f)
      if (f > 0 !== lit) {
        lit = f > 0
        sticky.toggleAttribute('data-lit', lit)
      }
      if (f >= 1 !== hidden) {
        hidden = f >= 1
        sticky.style.visibility = hidden ? 'hidden' : ''
      }

      // The section underneath settles from half size as the hole opens (ease-out quad).
      const next = m.next && f < 1 ? (0.5 + 0.5 * (1 - (1 - f) ** 2)).toFixed(4) : ''
      if (next !== scale) {
        scale = next
        for (const el of m.scaled) {
          el.style.setProperty('scale', scale)
          el.style.setProperty('will-change', scale ? 'scale' : '')
        }
      }
    }

    const measure = () => {
      reducedRef.current = reduced.matches
      const distance = Math.max(0, track.offsetHeight - sticky.offsetHeight)
      const sibling = track.nextElementSibling
      let held: HTMLElement | null = null
      let arrival = 1
      if (
        distance > 0 &&
        sibling instanceof HTMLElement &&
        sibling.hasAttribute('data-dive-arrival')
      ) {
        arrival =
          (sibling.getBoundingClientRect().top - track.getBoundingClientRect().top) / distance
        // Only a hand-off if the overlap CSS actually slid the section under the stage.
        if (arrival < 1) held = sibling
      }
      const before = metricsRef.current
      if (before.next && before.next !== held) {
        for (const el of before.scaled) {
          el.style.removeProperty('scale')
          el.style.removeProperty('will-change')
        }
        scale = ''
      }
      metricsRef.current = {
        distance,
        arrival,
        next: held,
        scaled: held ? [...held.querySelectorAll<HTMLElement>('[data-dive-scale]')] : [],
      }

      const s = sticky.getBoundingClientRect()
      const c = cell.getBoundingClientRect()
      if (!s.width || !s.height) return
      insetsRef.current = {
        top: c.top - s.top,
        right: s.right - c.right,
        bottom: s.bottom - c.bottom,
        left: c.left - s.left,
      }
      setFrame((prev) => {
        const next = {
          x: (c.left - s.left) / s.width,
          y: (c.top - s.top) / s.height,
          width: c.width / s.width,
          height: c.height / s.height,
        }
        const same =
          prev &&
          Math.abs(prev.x - next.x) < 1e-4 &&
          Math.abs(prev.y - next.y) < 1e-4 &&
          Math.abs(prev.width - next.width) < 1e-4 &&
          Math.abs(prev.height - next.height) < 1e-4
        return same ? prev : next
      })
      update()
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(track)
    observer.observe(sticky)
    observer.observe(cell)
    const sibling = track.nextElementSibling
    if (sibling) observer.observe(sibling)
    reduced.addEventListener('change', measure)
    const unsubscribe = scrollYProgress.on('change', update)
    return () => {
      observer.disconnect()
      reduced.removeEventListener('change', measure)
      unsubscribe()
      sticky.removeAttribute('data-lit')
      sticky.style.visibility = ''
      for (const el of metricsRef.current.scaled) {
        el.style.removeProperty('scale')
        el.style.removeProperty('will-change')
      }
    }
  }, [scrollYProgress, takeover, reveal, clipPath])

  return (
    <section
      ref={trackRef}
      className={styles.track}
      aria-labelledby={labelledBy}
      data-dive-track=""
    >
      <div ref={stickyRef} className={styles.sticky}>
        <motion.div ref={copyRef} className={styles.copy} style={{ opacity: copyOpacity }}>
          {copy}
          <p className={styles.cue}>
            <span className={styles.cueIcon} aria-hidden="true" />
            {cue}
          </p>
        </motion.div>
        <div ref={cellRef} className={styles.cell} />
        <motion.div className={styles.panel} style={{ clipPath }}>
          <SpiralScene
            phrase={phrase}
            colours={colours}
            ringCount={ringCount}
            dive={scrollYProgress}
            reveal={reveal}
            frame={frame}
          />
        </motion.div>
      </div>
      <div className={styles.runway} aria-hidden="true" />
    </section>
  )
}
