import { useEffect, useRef, useState } from 'react'

import { INTRO_DURATION, getLogoIntro } from './logoIntro'
import { LOGO_PATH, LOGO_VIEWBOX } from './logoPath'

import styles from './LogoMark.module.css'

type IntroPhase = 'pending' | 'playing' | 'done'

/** Pause before the dot appears, in milliseconds. */
const INTRO_DELAY = 150
/**
 * Past this point in the page load the CSS fallback has already revealed the
 * mark (see `LogoMark.module.css`), so replaying it from a dot would flash.
 */
const LATE_HYDRATION = 1400

/**
 * Brand mark, recreated from vectorcraft/recreated-logo.svg. Paints with currentColor.
 *
 * With `intro`, the mark grows on page load from a dot through an ink splatter
 * into its final form, never larger than its finished size. The server render
 * keeps the final path, hidden until the entrance starts; with reduced motion,
 * late hydration or no JavaScript it simply shows the final mark.
 */
export function LogoMark({ className, intro = false }: { className?: string; intro?: boolean }) {
  const bodyRef = useRef<SVGPathElement>(null)
  const dropsRef = useRef<SVGGElement>(null)
  const [phase, setPhase] = useState<IntroPhase>(intro ? 'pending' : 'done')

  useEffect(() => {
    if (!intro) return undefined
    const body = bodyRef.current
    const drops = dropsRef.current
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!body || !drops || reduceMotion || performance.now() > LATE_HYDRATION) {
      setPhase('done')
      return undefined
    }

    const { frame } = getLogoIntro()
    const circles = Array.from(drops.querySelectorAll('circle'))
    const draw = (u: number) => {
      const f = frame(u)
      body.setAttribute('d', f.d)
      f.drops.forEach((drop, i) => {
        circles[i]?.setAttribute('cx', drop.x.toFixed(1))
        circles[i]?.setAttribute('cy', drop.y.toFixed(1))
        circles[i]?.setAttribute('r', drop.r.toFixed(1))
      })
    }

    draw(0)
    setPhase('playing')

    let raf = 0
    let start: number | undefined
    const tick = (now: number) => {
      start ??= now
      const u = (now - start - INTRO_DELAY) / INTRO_DURATION
      if (u >= 1) {
        body.setAttribute('d', LOGO_PATH)
        setPhase('done')
        return
      }
      draw(Math.max(0, u))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      body.setAttribute('d', LOGO_PATH)
    }
  }, [intro])

  return (
    <svg
      className={[className, intro && styles.intro].filter(Boolean).join(' ')}
      viewBox={LOGO_VIEWBOX}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      data-intro={intro ? phase : undefined}
    >
      <path ref={bodyRef} d={LOGO_PATH} />
      {intro && phase !== 'done' && (
        <g ref={dropsRef}>
          {Array.from({ length: getLogoIntro().dropCount }, (_, i) => (
            <circle key={i} r={0} />
          ))}
        </g>
      )}
    </svg>
  )
}
