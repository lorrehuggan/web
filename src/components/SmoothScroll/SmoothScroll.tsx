import Lenis from 'lenis'
import { createContext, type ReactNode, type RefObject, useContext, useEffect, useRef } from 'react'

/**
 * Page-wide Lenis smooth scroll. Lenis drives the native scroll position, so
 * Motion's `useScroll` and sticky positioning keep working unchanged. Skipped
 * entirely for `prefers-reduced-motion`. Lenis's own CSS is imported in `styles.css`.
 */

const LenisContext = createContext<RefObject<Lenis | null>>({ current: null })

export function SmoothScroll({ children }: { children: ReactNode }) {
  const lenisRef = useRef<Lenis | null>(null)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined
    const lenis = new Lenis({ autoRaf: true, anchors: true })
    lenisRef.current = lenis
    return () => {
      lenis.destroy()
      lenisRef.current = null
    }
  }, [])

  return <LenisContext value={lenisRef}>{children}</LenisContext>
}

/** The page's Lenis instance (null before mount, or with reduced motion). Read it in effects/frames. */
export function useLenis() {
  return useContext(LenisContext)
}
