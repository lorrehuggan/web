import type { MotionValue } from 'motion/react'
import { Geometry, Mesh, Program, Renderer, Texture } from 'ogl'
import { type CSSProperties, useEffect, useRef, useState } from 'react'

import { useLenis } from '../SmoothScroll/SmoothScroll'
import { drawAtlas } from './atlas'
import { buildLayout, MAX_RINGS } from './layout'
import {
  fragment,
  holeFragment,
  holeVertex,
  MAX_RIPPLES,
  MOUSE_RADIUS,
  RIPPLE,
  vertex,
} from './shaders'

import styles from './SpiralScene.module.css'

/**
 * Typographic vortex: concentric rings of mono letters on one instanced WebGL2
 * mesh (OGL). Rings counter-rotate; scroll flicks wind them; letters crumble
 * to dots near the cursor; click-and-hold charges the vortex and releasing it
 * sends a ripple out. With `dive`, scroll progress zooms and twists into it;
 * with `reveal`, a transparent hole then opens at the centre so whatever is
 * laid out behind the scene shows through (the panel colour is painted by the
 * canvas itself while the hole is open, and the root's CSS background drops).
 *
 * - Labels are HTML overlays; nothing textual is drawn by the shader.
 * - Pauses off screen, in hidden tabs and once the hole covers the whole
 *   scene. DPR capped at 2, antialias off.
 * - `prefers-reduced-motion`: time is frozen, no ripples, no hold, no dive.
 * - Without WebGL2 it shows the dark panel and the centre dot only.
 */

export interface SpiralColours {
  /** Panel colour behind the rings. */
  readonly background: string
  /** Letter and dot colour. */
  readonly ink: string
  /** The solid dot at the centre. */
  readonly centre: string
}

/** Rectangle the vortex is centred and fitted in, as fractions of the scene (0–1). */
export interface SpiralFrame {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface SpiralSceneProps {
  /** Repeated around the rings, uppercased. A "." renders as a filled dot. */
  readonly phrase: string
  readonly colours?: Partial<SpiralColours>
  /** 2–64; defaults to 30. */
  readonly ringCount?: number
  /** Hover crumble, click-and-hold and the cursor label. Defaults to true. */
  readonly interactive?: boolean
  /** Scroll progress 0–1 that drives the dive (zoom and twist). */
  readonly dive?: MotionValue<number>
  /**
   * 0–1 opening of the transparent hole at the vortex centre; 1 = the hole's
   * radius reaches the scene's corners (half its diagonal) and rendering stops.
   */
  readonly reveal?: MotionValue<number>
  /** Where the vortex sits at rest; it re-centres on the whole scene as the dive takes over. */
  readonly frame?: SpiralFrame
  /** Font stack for the atlas; defaults to the page's `--font-mono`. */
  readonly fontFamily?: string
  readonly className?: string
}

const DEFAULT_COLOURS: SpiralColours = { background: '#232323', ink: '#ffffff', centre: '#f1eee7' }
const FULL_FRAME: SpiralFrame = { x: 0, y: 0, width: 1, height: 1 }
const MAX_DPR = 2

const LABELS = {
  mouse: 'Click & hold',
  touch: 'Tap & hold',
  charging: 'Keep holding',
  ready: 'Release',
} as const

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** Frame-rate independent easing factor for a time constant `tau` (seconds). */
const ease = (dt: number, tau: number) => 1 - Math.exp(-dt / tau)

/** Parses any CSS colour into 0–1 RGB by letting a 2D canvas normalise it. */
function toRgb(colour: string): [number, number, number] {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!ctx) return [1, 1, 1]
  ctx.fillStyle = colour
  ctx.fillRect(0, 0, 1, 1)
  const [r = 255, g = 255, b = 255] = ctx.getImageData(0, 0, 1, 1).data
  return [r / 255, g / 255, b / 255]
}

function supportsWebgl2() {
  const probe = document.createElement('canvas').getContext('webgl2')
  probe?.getExtension('WEBGL_lose_context')?.loseContext()
  return !!probe
}

export function SpiralScene({
  phrase,
  colours,
  ringCount = 30,
  interactive = true,
  dive,
  reveal,
  frame,
  fontFamily,
  className,
}: SpiralSceneProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  const lenisRef = useLenis()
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

  // Wakes the render loop when the hole starts closing again after it parked.
  const wakeRef = useRef<(() => void) | null>(null)
  useEffect(() => reveal?.on('change', () => wakeRef.current?.()), [reveal])

  const background = colours?.background ?? DEFAULT_COLOURS.background
  const ink = colours?.ink ?? DEFAULT_COLOURS.ink
  const centre = colours?.centre ?? DEFAULT_COLOURS.centre

  useEffect(() => {
    const root = rootRef.current
    const canvas = canvasRef.current
    const label = labelRef.current
    if (!root || !canvas || !label) return undefined

    if (!supportsWebgl2()) {
      root.dataset.fallback = 'true'
      return undefined
    }
    delete root.dataset.fallback
    // Bumped when a lost WebGL context is restored, which rebuilds the scene.
    root.dataset.generation = String(generation)

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    const family =
      fontFamily ?? (getComputedStyle(root).getPropertyValue('--font-mono').trim() || 'monospace')

    const renderer = new Renderer({
      canvas,
      dpr: Math.min(window.devicePixelRatio || 1, MAX_DPR),
      alpha: true,
      depth: false,
      antialias: false,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
      webgl: 2,
    })
    const { gl } = renderer
    // Opaque panel colour, so the hole pass has something to cut out of.
    const [bgR, bgG, bgB] = toRgb(background)
    gl.clearColor(bgR, bgG, bgB, 1)

    const layout = buildLayout(phrase, ringCount)
    const rings = layout.radii.length

    const texture = new Texture(gl, {
      image: drawAtlas(layout.glyphs, family),
      generateMipmaps: true,
      minFilter: gl.LINEAR_MIPMAP_LINEAR,
      magFilter: gl.LINEAR,
    })

    const geometry = new Geometry(gl, {
      position: { size: 2, data: new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]) },
      aShape: { instanced: 1, size: 4, data: layout.shape },
      aGlyph: { instanced: 1, size: 4, data: layout.glyph },
    })

    const ringData = new Float32Array(MAX_RINGS * 4)
    const rippleData = new Float32Array(MAX_RIPPLES * 4)
    const resolution = [1, 1]
    const centrePx = [0, 0]
    const mouse = [0, 0]
    const uniforms = {
      tAtlas: { value: texture },
      uTime: { value: 0 },
      uClock: { value: 0 },
      uRing: { value: ringData },
      uRipples: { value: rippleData },
      uResolution: { value: resolution },
      uCenter: { value: centrePx },
      uScale: { value: 1 },
      uTwist: { value: 0 },
      uMouse: { value: mouse },
      uMouseInfluence: { value: 0 },
      uMouseRadius: { value: MOUSE_RADIUS },
      uLight: { value: 0 },
      uAlpha: { value: 0 },
      uInk: { value: toRgb(ink) },
      uCentreColour: { value: toRgb(centre) },
    }

    const program = new Program(gl, {
      vertex,
      fragment,
      uniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      cullFace: false,
    })
    const mesh = new Mesh(gl, { geometry, program, mode: gl.TRIANGLE_STRIP })

    // Second pass: the dive hole (see `holeVertex`).
    const holeGeometry = new Geometry(gl, {
      position: { size: 2, data: new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]) },
    })
    const holeUniforms = {
      uResolution: { value: resolution },
      uCenter: { value: centrePx },
      uRadius: { value: 0 },
    }
    const holeProgram = new Program(gl, {
      vertex: holeVertex,
      fragment: holeFragment,
      uniforms: holeUniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      cullFace: false,
    })
    holeProgram.setBlendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA)
    const holeMesh = new Mesh(gl, {
      geometry: holeGeometry,
      program: holeProgram,
      mode: gl.TRIANGLE_STRIP,
    })

    // Once the web font has loaded, redraw the atlas with the real face.
    let disposed = false
    const redrawAtlas = async () => {
      try {
        await document.fonts?.load(`400 64px ${family}`)
      } catch {
        // Keep the fallback face.
      }
      if (disposed) return
      texture.image = drawAtlas(layout.glyphs, family)
      texture.needsUpdate = true
    }
    void redrawAtlas()

    // --- Simulation state -------------------------------------------------
    let width = 1
    let height = 1
    let time = 0
    let clock = 0
    let last = 0
    let raf = 0
    let onScreen = true
    // True once the hole covers everything: nothing to draw until it closes.
    let parked = false

    const offsets = new Float32Array(rings)
    const ringGather = new Float32Array(rings)
    const ringCharge = new Float32Array(rings)
    let velocity = 0
    let smoothVelocity = 0
    let lastScrollY = window.scrollY

    let holding = false
    let charge = 0
    let holdTime = 0
    let gather = 0
    let freeze = 0

    let rippleSlot = 0
    const fronts = new Float32Array(MAX_RIPPLES)
    const addRipple = (strength: number) => {
      if (reduced.matches) return
      rippleData[rippleSlot * 4] = clock
      rippleData[rippleSlot * 4 + 1] = strength
      rippleSlot = (rippleSlot + 1) % MAX_RIPPLES
    }

    const pointer = { x: 0, y: 0, inside: false, touch: false, dx: 0, dy: 0, influence: 0 }
    let labelText = ''
    let labelShown = false
    let lit = false

    const resize = () => {
      const rect = root.getBoundingClientRect()
      width = Math.max(1, rect.width)
      height = Math.max(1, rect.height)
      renderer.dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
      renderer.setSize(width, height)
      resolution[0] = width
      resolution[1] = height
    }

    const frameStep = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60
      last = now
      const still = reduced.matches
      clock += dt
      if (!still) time += dt

      // View: rest frame → whole scene as the dive takes over, then zoom and twist.
      const p = still ? 0 : clamp(diveRef.current?.get() ?? 0, 0, 1)
      const takeover = smoothstep(0.02, 0.3, p)
      const f = frameRef.current
      const restW = f.width * width
      const restH = f.height * height
      const cx = lerp(f.x * width + restW / 2, width / 2, takeover)
      const cy = lerp(f.y * height + restH / 2, height / 2, takeover)
      const fit = (1.1 * Math.max(restW, restH)) / restH
      const depth = Math.pow(clamp((p - 0.02) / 0.92, 0, 1), 1.3)
      const scale = (restH / 2) * fit * Math.pow(6 / fit, depth)

      // Scroll velocity winds the rings: decay, clamp, smooth.
      const lenis = lenisRef.current
      const scrollY = window.scrollY
      const sample = clamp(lenis ? lenis.velocity : scrollY - lastScrollY, -40, 40)
      lastScrollY = scrollY
      velocity *= Math.exp(-5 * dt)
      if (Math.abs(sample) > Math.abs(velocity)) velocity = sample
      smoothVelocity += (velocity - smoothVelocity) * ease(dt, 0.12)

      // Click-and-hold: charge, gather inward, freeze the spin.
      if (holding) {
        charge = Math.min(1, charge + dt / 0.9)
        holdTime += dt
        gather = 1 - Math.exp(-holdTime / 4)
      }
      freeze += ((holding ? 1 : 0) - freeze) * ease(dt, 0.15)

      for (let k = 0; k < MAX_RIPPLES; k++) {
        const age = clock - (rippleData[k * 4] ?? 0)
        const live = (rippleData[k * 4 + 1] ?? 0) > 0 && age >= 0 && age <= RIPPLE.duration
        const life = age / RIPPLE.duration
        fronts[k] = live ? RIPPLE.reach * (1 - (1 - life) * (1 - life)) : -1
      }

      for (let i = 0; i < rings; i++) {
        const speed = layout.speeds[i] ?? 0
        if (!still) offsets[i] = (offsets[i] ?? 0) + speed * (smoothVelocity - freeze) * dt
        if (holding) {
          ringGather[i] = gather
          ringCharge[i] = charge
        } else {
          // Charge drains ring by ring as a ripple front passes; slowly otherwise.
          const radius = layout.radii[i] ?? 0
          let passed = false
          for (const front of fronts) if (front >= radius) passed = true
          const keep = Math.exp(-dt / (passed ? 0.12 : 0.8))
          ringGather[i] = (ringGather[i] ?? 0) * keep
          ringCharge[i] = (ringCharge[i] ?? 0) * keep
        }
        // Base spin (time × speed) is applied in the shader; this is everything on top of it.
        ringData[i * 4] = offsets[i] ?? 0
        ringData[i * 4 + 1] = ringGather[i] ?? 0
        ringData[i * 4 + 2] = ringCharge[i] ?? 0
      }

      // Pointer → design space with the shader's centre and scale (y up), then
      // lag the position (rate 14) and ease the influence (rate 6, to 0 on leave).
      const active = pointer.inside && interactiveRef.current
      pointer.influence += ((active ? 1 : 0) - pointer.influence) * ease(dt, 1 / 6)
      const tx = (pointer.x - cx) / scale
      const ty = -(pointer.y - cy) / scale
      pointer.dx += (tx - pointer.dx) * ease(dt, 1 / 14)
      pointer.dy += (ty - pointer.dy) * ease(dt, 1 / 14)
      mouse[0] = pointer.dx
      mouse[1] = pointer.dy
      uniforms.uMouseInfluence.value = pointer.influence

      centrePx[0] = cx
      centrePx[1] = cy
      uniforms.uTime.value = time
      uniforms.uClock.value = clock
      uniforms.uScale.value = scale
      uniforms.uTwist.value = -1.2 * depth
      uniforms.uAlpha.value = Math.min(1, clock / 0.5)

      // Dive hole: radius grows to half the diagonal, so f = 1 clears the corners.
      const open = still ? 0 : clamp(revealRef.current?.get() ?? 0, 0, 1)
      const light = (Math.hypot(width, height) / 2) * open
      uniforms.uLight.value = light
      holeUniforms.uRadius.value = light
      if (light > 0 !== lit) {
        lit = light > 0
        root.toggleAttribute('data-lit', lit)
      }
      parked = open >= 1

      // Cursor label (HTML overlay).
      const showLabel = active && !still
      if (showLabel !== labelShown) {
        labelShown = showLabel
        label.hidden = !showLabel
      }
      if (showLabel) {
        const text = !holding
          ? pointer.touch
            ? LABELS.touch
            : LABELS.mouse
          : charge < 1
            ? LABELS.charging
            : LABELS.ready
        if (text !== labelText) {
          labelText = text
          label.textContent = text
        }
        label.style.transform = `translate3d(${pointer.x + 16}px, ${pointer.y + 16}px, 0)`
      }

      if (parked) return
      renderer.render({ scene: mesh })
      if (light > 0.5) renderer.render({ scene: holeMesh, clear: false })
    }

    const tick = (now: number) => {
      frameStep(now)
      raf = onScreen && !document.hidden && !parked ? requestAnimationFrame(tick) : 0
    }
    const play = () => {
      if (raf || !onScreen || document.hidden || parked) return
      last = 0
      raf = requestAnimationFrame(tick)
    }
    wakeRef.current = () => {
      if (!parked || (revealRef.current?.get() ?? 0) >= 1) return
      parked = false
      play()
    }
    const stop = () => {
      cancelAnimationFrame(raf)
      raf = 0
    }

    // --- Input ------------------------------------------------------------
    const setPointer = (e: PointerEvent) => {
      const rect = root.getBoundingClientRect()
      pointer.x = e.clientX - rect.left
      pointer.y = e.clientY - rect.top
      pointer.touch = e.pointerType === 'touch'
    }
    const release = (fire: boolean) => {
      if (!holding) return
      holding = false
      if (fire && charge >= 1) addRipple(0.7 + 0.6 * gather)
      charge = 0
      holdTime = 0
    }
    const onPointerMove = (e: PointerEvent) => {
      setPointer(e)
      pointer.inside = true
    }
    const onPointerLeave = (e: PointerEvent) => {
      if (holding && root.hasPointerCapture(e.pointerId)) return
      pointer.inside = false
      release(true)
    }
    const onPointerDown = (e: PointerEvent) => {
      if (!interactiveRef.current || reduced.matches || e.button !== 0) return
      setPointer(e)
      pointer.inside = true
      holding = true
      charge = 0
      holdTime = 0
      root.setPointerCapture(e.pointerId)
    }
    const onPointerUp = (e: PointerEvent) => {
      setPointer(e)
      release(true)
      if (e.pointerType === 'touch') pointer.inside = false
    }
    const onPointerCancel = () => {
      release(false)
      pointer.inside = false
    }
    const onContextMenu = (e: Event) => {
      if (holding) e.preventDefault()
    }

    root.addEventListener('pointermove', onPointerMove)
    root.addEventListener('pointerenter', onPointerMove)
    root.addEventListener('pointerleave', onPointerLeave)
    root.addEventListener('pointerdown', onPointerDown)
    root.addEventListener('pointerup', onPointerUp)
    root.addEventListener('pointercancel', onPointerCancel)
    root.addEventListener('contextmenu', onContextMenu)

    const onContextLost = (e: Event) => {
      e.preventDefault()
      stop()
    }
    const onContextRestored = () => setGeneration((g) => g + 1)
    canvas.addEventListener('webglcontextlost', onContextLost)
    canvas.addEventListener('webglcontextrestored', onContextRestored)

    const resizeObserver = new ResizeObserver(() => {
      resize()
      if (!raf) frameStep(performance.now())
    })
    resizeObserver.observe(root)

    const intersection = new IntersectionObserver(([entry]) => {
      onScreen = entry?.isIntersecting ?? true
      if (onScreen) play()
      else stop()
    })
    intersection.observe(root)

    const onVisibility = () => (document.hidden ? stop() : play())
    document.addEventListener('visibilitychange', onVisibility)

    // Entrance: fade in while a full-strength ripple unfolds from the centre.
    resize()
    addRipple(1)
    play()

    return () => {
      disposed = true
      stop()
      wakeRef.current = null
      root.removeAttribute('data-lit')
      resizeObserver.disconnect()
      intersection.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      root.removeEventListener('pointermove', onPointerMove)
      root.removeEventListener('pointerenter', onPointerMove)
      root.removeEventListener('pointerleave', onPointerLeave)
      root.removeEventListener('pointerdown', onPointerDown)
      root.removeEventListener('pointerup', onPointerUp)
      root.removeEventListener('pointercancel', onPointerCancel)
      root.removeEventListener('contextmenu', onContextMenu)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      geometry.remove()
      program.remove()
      holeGeometry.remove()
      holeProgram.remove()
      gl.deleteTexture(texture.texture)
    }
  }, [phrase, ringCount, fontFamily, background, ink, centre, lenisRef, generation])

  const style: CSSProperties & Record<`--${string}`, string> = {
    '--spiral-bg': background,
    '--spiral-ink': ink,
    '--spiral-centre': centre,
  }

  return (
    <div
      ref={rootRef}
      className={className ? `${styles.root} ${className}` : styles.root}
      style={style}
    >
      <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
      <span ref={labelRef} className={styles.label} aria-hidden="true" hidden />
    </div>
  )
}
