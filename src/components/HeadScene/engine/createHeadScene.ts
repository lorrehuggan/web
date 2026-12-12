import {
  CanvasTexture,
  Color,
  DirectionalLight,
  HemisphereLight,
  LinearMipmapLinearFilter,
  Matrix4,
  OrthographicCamera,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'

import { drawAtlas, type Palette } from './atlas'
import { createBubble, type Surroundings } from './bubble'
import { type CalloutUniforms, createCallouts } from './callouts'
import { createHardware, createStudio } from './hardware'
import { createHorizon } from './horizon'
import type { HeadLayout } from './layout'
import { clamp, ease, lerp, smoothstep } from './math'
import { createPost } from './post'
import { createTiles, createTileUniforms } from './tiles'

/**
 * The hero scene: a head assembled from the stuff of software, in front of a
 * black hole.
 *
 * - The head and neck turn towards the pointer on springs; with no pointer
 *   (touch, idle) it looks around slowly on its own.
 * - Tiles facing the camera lift under the pointer. A click sends a ripple
 *   across them; press and hold pulls the head apart around the bubble inside
 *   it, a liquid mirror that reflects the hole and the tiles drifting past.
 * - `getDive` (scroll progress 0–1) flies the camera through the head and into
 *   the hole; `getReveal` (0–1) opens a transparent hole in the shadow, so
 *   whatever is laid out behind the canvas shows through the event horizon.
 * - The lens is focused on the head, so the backdrop sits out of focus behind
 *   it; the dive pulls focus onto the hole.
 * - Rendering stops off screen, in hidden tabs and once the hole covers the
 *   scene. The pixel ratio is capped; if frames run long the depth of field
 *   goes first, then the pixel ratio backs off.
 */

/** Rectangle the head is centred and fitted in, as fractions of the scene (0–1). */
export interface SceneFrame {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface HeadSceneOptions {
  readonly root: HTMLElement
  readonly canvas: HTMLCanvasElement
  /**
   * Where every tile sits, from `loadHeadLayout`. Started by the caller so it
   * runs while this module loads; awaited only once the rest is set up.
   */
  readonly layout: Promise<HeadLayout>
  /** Labels for the drafting callouts around the head. */
  readonly callouts: readonly string[]
  /** Statements set large on the head's paper cards. */
  readonly notes: readonly string[]
  readonly palette: Palette
  readonly mono: string
  readonly sans: string
  /** Scroll progress 0–1 that drives the dive. */
  readonly getDive: () => number
  /** 0–1 opening of the transparent hole; at 1 rendering stops. */
  readonly getReveal: () => number
  readonly getFrame: () => SceneFrame
  readonly isInteractive: () => boolean
  /** The first frame has been drawn. */
  readonly onReady: () => void
  /** The WebGL context was lost and has come back: rebuild the scene. */
  readonly onContextRestored: () => void
}

export interface HeadSceneHandle {
  /** Restart rendering after the reveal has parked it. */
  wake(): void
  dispose(): void
}

const MAX_DPR = 2
const MIN_DPR = 0.75
/** Camera distance from the head at rest. */
const DISTANCE = 9
/** The point the camera frames: the middle of the bust. */
const TARGET = new Vector3(0, -0.6, 0)
/** World height and width the frame has to hold: the bust, and the bust with its callouts. */
const SPAN_Y = 4.3
const SPAN_X = 3.4
const SPAN_X_BARE = 2.7
/** Below this many pixels per world unit the callout labels are too small to read. */
const CALLOUT_MIN_SCALE = 150
const ENTRANCE_SECONDS = 2.8
/** What the lens is focused on at rest: the middle of the head. */
const FOCUS = new Vector3(0, -0.2, 0)
/** Blur radius of whatever is furthest out of focus, in world units at the head's distance. */
const BLUR = 0.034
/** Strength of the god rays at rest. */
const RAYS = 1
/** The blur's sampling gets coarse past this many device pixels. */
const MAX_BLUR = 22

export async function createHeadScene(options: HeadSceneOptions): Promise<HeadSceneHandle> {
  const { root, canvas, palette } = options

  const renderer = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: false,
    premultipliedAlpha: true,
    powerPreference: 'high-performance',
  })
  renderer.autoClear = false
  renderer.setClearColor(0x000000, 0)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap

  const signal = new Color(palette.signal)
  const tan = new Color(palette.tan)
  const hot = new Color(1, 0.93, 0.84)

  // --- Scene ------------------------------------------------------------------
  const scene = new Scene()
  const camera = new PerspectiveCamera(30, 1, 0.05, 80)
  camera.matrixAutoUpdate = false
  const screenCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

  const studio = createStudio(tan, signal)
  const pmrem = new PMREMGenerator(renderer)
  const environment = pmrem.fromScene(studio.scene, 0.03)
  scene.environment = environment.texture
  scene.environmentIntensity = 0.8
  studio.dispose()
  pmrem.dispose()

  const key = new DirectionalLight(0xfff0e0, 2.9)
  key.position.set(-3.6, 4.8, 6.2)
  key.target.position.copy(TARGET)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.camera.left = -3.2
  key.shadow.camera.right = 3.2
  key.shadow.camera.top = 3.4
  key.shadow.camera.bottom = -3.4
  key.shadow.camera.near = 1
  key.shadow.camera.far = 22
  key.shadow.bias = -0.0006
  key.shadow.normalBias = 0.012
  key.shadow.radius = 2.5
  // The hole's light from behind: a warm rim on one side, a cool one on the other.
  const rimWarm = new DirectionalLight(tan, 1.7)
  rimWarm.position.set(-3.5, 2.5, -6)
  const rimCool = new DirectionalLight(signal, 0.7)
  rimCool.position.set(5, 1, -4.5)
  const ambient = new HemisphereLight(0xbfc4ff, 0x2a211a, 0.22)
  scene.add(key, key.target, rimWarm, rimCool, ambient)

  // The atlas is drawn with the page's fonts. They have usually loaded by now;
  // if not, it is drawn with what there is and redrawn once they arrive.
  const fonts = [`500 12px ${options.mono}`, `700 24px ${options.sans}`]
  let fontsReady = false
  try {
    fontsReady = fonts.every((font) => document.fonts.check(font))
  } catch {
    // An unparsable font list: draw now, and let the redraw below sort it out.
  }
  const atlasContent = { notes: options.notes, palette, mono: options.mono, sans: options.sans }
  const atlasTexture = new CanvasTexture(drawAtlas(atlasContent))
  atlasTexture.colorSpace = SRGBColorSpace
  atlasTexture.minFilter = LinearMipmapLinearFilter
  atlasTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())

  const tileUniforms = createTileUniforms()
  // Empty until the layout arrives, but in the scene so its shaders compile meanwhile.
  const tiles = createTiles(atlasTexture, tileUniforms)
  scene.add(tiles.mesh)

  const hardware = createHardware(signal)
  hardware.group.rotation.order = 'YXZ'
  scene.add(hardware.group)
  const bubble = createBubble(signal)
  hardware.head.add(bubble.object)

  const calloutUniforms: CalloutUniforms = {
    uHeadRot: tileUniforms.uHeadRot,
    uHeadVel: tileUniforms.uHeadVel,
    uAlpha: { value: 0 },
    uPixelRatio: { value: 1 },
    tDepth: { value: null },
    uResolution: { value: new Vector2(1, 1) },
  }
  const callouts = createCallouts(
    options.callouts,
    {
      mono: options.mono,
      text: palette.paper,
      accent: palette.signal,
      halo: 'rgb(7 7 9 / 60%)',
      line: new Color(palette.paper).multiplyScalar(0.55),
    },
    calloutUniforms,
  )
  // Annotations on the picture, not things in it: drawn over it, past the lens.
  const overlay = new Scene()
  overlay.add(...callouts.objects)

  const horizon = createHorizon({ hot, warm: tan, cool: signal })
  /** NDC depth the backdrop is drawn at: the hole's. */
  let backdropDepth = 1
  const post = createPost(renderer, camera, {
    drawScene() {
      horizon.blit(renderer, screenCamera, backdropDepth)
      renderer.render(scene, camera)
    },
    drawOverlay(depth, width, height) {
      if (calloutUniforms.uAlpha.value <= 0) return
      calloutUniforms.tDepth.value = depth
      calloutUniforms.uResolution.value.set(width, height)
      renderer.render(overlay, camera)
    },
    raysSource: horizon.light,
    // Towards the signal colour, kept bright: a tint, not a dimming.
    raysTail: signal
      .clone()
      .lerp(new Color(1, 1, 1), 0.25)
      .multiplyScalar(1.15),
  })

  /** The disc's brightness, and the bubble's view of the hole. */
  let gain = 0
  const faceInvViewProj = new Matrix4()
  const surroundings: Surroundings = {
    scene,
    drawHole(eye) {
      faceInvViewProj.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse).invert()
      horizon.renderFrom(renderer, screenCamera, {
        invViewProj: faceInvViewProj,
        camPos: eye.position,
        time,
        gain,
      })
    },
  }

  /** Frees everything on the GPU. */
  const release = () => {
    tiles.dispose()
    hardware.dispose()
    bubble.dispose()
    callouts.dispose()
    horizon.dispose()
    post.dispose()
    atlasTexture.dispose()
    environment.dispose()
    key.shadow.dispose()
    renderer.dispose()
  }

  let disposed = false
  const redrawAtlas = async () => {
    try {
      await Promise.all(fonts.map((font) => document.fonts.load(font)))
    } catch {
      return
    }
    if (disposed) return
    atlasTexture.image = drawAtlas(atlasContent)
    atlasTexture.needsUpdate = true
  }
  if (!fontsReady) void redrawAtlas()

  // --- State ------------------------------------------------------------------
  let width = 1
  let height = 1
  let dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
  let time = 0
  let last = 0
  let raf = 0
  let onScreen = true
  let parked = false
  let ready = false
  let slowFrames = 0
  /** The depth of field, and 0–1 how much of its blur is left. */
  const lens = { on: true, amount: 1 }

  const pointer = {
    clientX: 0,
    clientY: 0,
    /** A fine pointer is somewhere over the page. */
    present: false,
    lastMove: -10,
    /** Eased 0–1 strength of the hover lift. */
    amount: 0,
    x: 0,
    y: 0,
  }
  const headPose = { yaw: 0, pitch: 0, yawVel: 0, pitchVel: 0 }
  const view = { swayX: 0, swayY: 0 }
  const hold = { active: false, open: 0, velocity: 0 }

  const viewProj = new Matrix4()
  const invViewProj = new Matrix4()
  const lookAt = new Vector3()
  const up = new Vector3(0, 1, 0)
  const projected = new Vector3()
  const diveEnd = horizon.position.clone().add(new Vector3(0, 0.2, 3.1))

  const resize = () => {
    const rect = root.getBoundingClientRect()
    width = Math.max(1, rect.width)
    height = Math.max(1, rect.height)
    renderer.setPixelRatio(dpr)
    renderer.setSize(width, height, false)
    post.resize(width, height)
    horizon.setSize(width, height, dpr)
    calloutUniforms.uPixelRatio.value = dpr
    tileUniforms.uAspect.value = width / height
  }

  const frameStep = (now: number) => {
    const elapsed = last ? (now - last) / 1000 : 1 / 60
    const dt = Math.min(0.05, elapsed)
    last = now
    time += dt

    // If the GPU cannot keep up, give up the depth of field first (it is the
    // costliest effect), then resolution. Never back up: no oscillation.
    if (ready && elapsed > 1 / 40) slowFrames++
    else slowFrames = Math.max(0, slowFrames - 1)
    if (slowFrames > 45 && lens.on) {
      lens.on = false
      slowFrames = 0
    } else if (slowFrames > 45 && dpr > MIN_DPR) {
      dpr = Math.max(MIN_DPR, dpr - 0.25)
      slowFrames = 0
      resize()
    }
    // Eased, so the blur melts away rather than snapping off.
    lens.amount += ((lens.on ? 1 : 0) - lens.amount) * ease(dt, 0.25)

    const dive = clamp(options.getDive(), 0, 1)
    const reveal = clamp(options.getReveal(), 0, 1)
    const takeover = smoothstep(0.02, 0.3, dive)
    const depth = Math.pow(clamp((dive - 0.02) / 0.92, 0, 1), 1.3)
    const assemble = clamp(time / ENTRANCE_SECONDS, 0, 1)

    // Framing: fit the bust in its frame at rest, in the whole scene as the dive takes over.
    const frame = options.getFrame()
    const restW = frame.width * width
    const restH = frame.height * height
    const centreX = lerp(frame.x * width + restW / 2, width / 2, takeover)
    const centreY = lerp(frame.y * height + restH / 2, height / 2, takeover)
    const fit = (w: number, h: number) => {
      const roomy = Math.min(h / SPAN_Y, w / SPAN_X)
      return roomy >= CALLOUT_MIN_SCALE ? roomy : Math.min(h / SPAN_Y, w / SPAN_X_BARE)
    }
    const restScale = fit(restW, restH)
    const pxPerUnit = lerp(restScale, fit(width, height), takeover)

    // Pointer, relative to the canvas.
    const rect = root.getBoundingClientRect()
    const px = pointer.clientX - rect.left
    const py = pointer.clientY - rect.top
    const interactive = options.isInteractive() && dive < 0.05
    const hovering = pointer.present && interactive
    pointer.amount += ((hovering ? 1 : 0) - pointer.amount) * ease(dt, 0.18)
    pointer.x += ((px / width) * 2 - 1 - pointer.x) * ease(dt, 0.07)
    pointer.y += (1 - (py / height) * 2 - pointer.y) * ease(dt, 0.07)

    // Where to look: at the pointer while it moves, then drift back to a slow idle.
    const attention = hovering ? 1 - smoothstep(2.5, 6, time - pointer.lastMove) * 0.75 : 0
    const faceY = centreY - 0.5 * pxPerUnit
    const lookYaw = clamp(Math.atan2((px - centreX) / pxPerUnit, 2.4) * 0.95, -0.66, 0.66)
    const lookPitch = clamp(-Math.atan2((faceY - py) / pxPerUnit, 2.8) * 0.8, -0.3, 0.34)
    const idleYaw = 0.2 * Math.sin(time * 0.31) + 0.07 * Math.sin(time * 0.83 + 1.3)
    const idlePitch = 0.05 * Math.sin(time * 0.47 + 0.6) + 0.02
    const calm = (1 - smoothstep(0.02, 0.22, dive)) * smoothstep(0.75, 1, assemble)
    const targetYaw = lerp(idleYaw, lookYaw, attention) * calm
    const targetPitch = lerp(idlePitch, lookPitch, attention) * calm
    // A lightly under-damped spring: the head overshoots a hair and settles.
    const stiffness = 34
    const damping = 9.5
    headPose.yawVel += (stiffness * (targetYaw - headPose.yaw) - damping * headPose.yawVel) * dt
    headPose.pitchVel +=
      (stiffness * (targetPitch - headPose.pitch) - damping * headPose.pitchVel) * dt
    headPose.yaw += headPose.yawVel * dt
    headPose.pitch += headPose.pitchVel * dt
    const roll = -headPose.yaw * 0.09
    tileUniforms.uHeadRot.value.set(headPose.yaw, headPose.pitch, roll)
    tileUniforms.uHeadVel.value.set(headPose.yawVel, headPose.pitchVel)
    hardware.group.rotation.set(headPose.pitch, headPose.yaw, roll)

    // Press and hold pulls the head apart; letting go springs it back.
    const openTarget = hold.active && interactive ? 1 : 0
    hold.velocity += (20 * (openTarget - hold.open) - (hold.active ? 8 : 6) * hold.velocity) * dt
    hold.open += hold.velocity * dt

    // Camera: a little parallax from the pointer, then the dive through the head.
    view.swayX += ((hovering ? pointer.x * 0.32 : 0) - view.swayX) * ease(dt, 0.5)
    view.swayY += ((hovering ? pointer.y * 0.16 : 0) - view.swayY) * ease(dt, 0.5)
    const travel = depth * depth * (3 - 2 * depth)
    camera.position.set(
      lerp(TARGET.x + view.swayX, diveEnd.x, travel),
      lerp(TARGET.y + view.swayY, diveEnd.y, travel),
      lerp(DISTANCE, diveEnd.z, travel),
    )
    lookAt.copy(TARGET).lerp(horizon.position, smoothstep(0.05, 0.6, depth))
    camera.matrix.lookAt(camera.position, lookAt, up).setPosition(camera.position)
    camera.matrixWorld.copy(camera.matrix)
    camera.matrixWorldInverse.copy(camera.matrix).invert()

    // Off-axis projection: `pxPerUnit` at the head's distance, centred on the frame.
    const focal = pxPerUnit * DISTANCE
    const near = camera.near
    const far = camera.far
    const e = camera.projectionMatrix.elements
    e.fill(0)
    e[0] = (2 * focal) / width
    e[5] = (2 * focal) / height
    e[8] = -((centreX / width) * 2 - 1)
    e[9] = -(1 - (centreY / height) * 2)
    e[10] = -(far + near) / (far - near)
    e[11] = -1
    e[14] = (-2 * far * near) / (far - near)
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    invViewProj.copy(viewProj).invert()

    tileUniforms.uTime.value = time
    tileUniforms.uAssemble.value = assemble
    tileUniforms.uExplode.value = Math.max(0, hold.open)
    tileUniforms.uTunnel.value = smoothstep(0.08, 0.66, dive)
    tileUniforms.uShrink.value = 1 - smoothstep(0.68, 0.9, dive)
    tileUniforms.uPointer.value.set(pointer.x, pointer.y, pointer.amount)
    tileUniforms.uRipple.value.z += dt
    tileUniforms.uViewProj.value.copy(viewProj)
    tileUniforms.uCamPos.value.copy(camera.position)

    hardware.update(
      time,
      headPose.yaw,
      clamp(hold.open, 0, 1),
      tileUniforms.uTunnel.value,
      assemble,
    )
    bubble.update(time, clamp(hold.open, 0, 1), tileUniforms.uTunnel.value, assemble)
    calloutUniforms.uAlpha.value =
      0.8 *
      smoothstep(0.8, 1, assemble) *
      (1 - smoothstep(0.01, 0.1, dive)) *
      (1 - clamp(hold.open * 2.5, 0, 1)) *
      (restScale >= CALLOUT_MIN_SCALE ? 1 : 0)

    // The hole opens around the black hole's centre and grows to the farthest corner.
    projected.copy(horizon.position).applyMatrix4(viewProj)
    const holeX = (projected.x * 0.5 + 0.5) * width
    const holeY = (1 - (projected.y * 0.5 + 0.5)) * height
    const reach = Math.hypot(Math.max(holeX, width - holeX), Math.max(holeY, height - holeY))
    parked = reveal >= 1
    if (parked) return

    gain = 0.3 * smoothstep(0, 0.5, assemble) * lerp(1, 0.8, depth)
    // Gone by the time the camera is through the head: nothing left to reflect in.
    if (tileUniforms.uTunnel.value < 0.46) bubble.reflect(renderer, surroundings)
    horizon.render(renderer, screenCamera, {
      invViewProj,
      camPos: camera.position,
      time,
      gain,
      revealX: holeX,
      revealY: holeY,
      revealRadius: reveal * reach * 1.05,
    })
    backdropDepth = clamp(projected.z, -1, 0.99999)
    post.render({
      dt,
      // On the head at rest; the dive pulls focus through it and onto the hole.
      focus: lerp(
        camera.position.distanceTo(FOCUS),
        camera.position.distanceTo(horizon.position),
        smoothstep(0.04, 0.4, dive),
      ),
      blur: lens.amount > 0.02 ? Math.min(MAX_BLUR, BLUR * pxPerUnit * dpr) * lens.amount : 0,
      // They come up as the head assembles, and pour through it when it is pulled apart.
      rays:
        RAYS *
        smoothstep(0.45, 1, assemble) *
        (1 + 0.7 * clamp(hold.open, 0, 1)) *
        // The rim of the opening lights up as a corona; held back so it does not white out the exit.
        lerp(1, 0.6, smoothstep(0, 0.25, reveal)),
      backdrop: backdropDepth,
      // By the time the hole reaches the corners nothing may be left on the canvas.
      fade: 1 - smoothstep(0.86, 1, reveal),
    })

    if (!ready) {
      ready = true
      options.onReady()
    }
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
  const stop = () => {
    cancelAnimationFrame(raf)
    raf = 0
  }

  // --- Warm-up --------------------------------------------------------------------
  // Everything so far runs while the layout is worked out in its worker. Spend
  // the rest of that wait compiling every shader, by drawing one frame with all
  // the passes on (the canvas is still hidden, and the frame fully faded out).
  // Otherwise they compile on the first frame, and the god rays and callouts,
  // which only come on partway through the entrance, would stall it there.
  resize()
  horizon.render(renderer, screenCamera, {
    invViewProj,
    camPos: camera.position,
    time: 0,
    gain: 0,
    revealX: 0,
    revealY: 0,
    revealRadius: 0,
  })
  renderer.compile(overlay, camera)
  post.render({ dt: 0, focus: DISTANCE, blur: 1, rays: 1, backdrop: 1, fade: 0 })
  // After a first draw of the scene: the reflection borrows its shadows.
  bubble.reflect(renderer, surroundings)

  try {
    tiles.place(await options.layout)
  } catch (error) {
    release()
    throw error
  }

  // --- Input --------------------------------------------------------------------
  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    pointer.clientX = event.clientX
    pointer.clientY = event.clientY
    pointer.present = true
    pointer.lastMove = time
  }
  const onPointerGone = () => {
    pointer.present = false
    hold.active = false
  }
  const ripple = (event: PointerEvent) => {
    const rect = root.getBoundingClientRect()
    tileUniforms.uRipple.value.set(
      ((event.clientX - rect.left) / width) * 2 - 1,
      1 - ((event.clientY - rect.top) / height) * 2,
      0,
      1,
    )
  }
  const onPointerDown = (event: PointerEvent) => {
    if (!options.isInteractive() || event.button !== 0) return
    ripple(event)
    // Holding is for fine pointers; on touch it would fight the scroll.
    if (event.pointerType !== 'touch') hold.active = true
  }
  const onPointerUp = (event: PointerEvent) => {
    if (hold.active && hold.open > 0.35) ripple(event)
    hold.active = false
  }
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  window.addEventListener('pointerup', onPointerUp, { passive: true })
  window.addEventListener('pointercancel', onPointerGone, { passive: true })
  window.addEventListener('blur', onPointerGone)
  document.documentElement.addEventListener('pointerleave', onPointerGone)
  root.addEventListener('pointerdown', onPointerDown)

  const onContextLost = (event: Event) => {
    event.preventDefault()
    stop()
  }
  canvas.addEventListener('webglcontextlost', onContextLost)
  canvas.addEventListener('webglcontextrestored', options.onContextRestored)

  const resizeObserver = new ResizeObserver(() => {
    resize()
    if (!raf && !parked) frameStep(performance.now())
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

  resize()
  play()

  return {
    wake() {
      if (!parked || options.getReveal() >= 1) return
      parked = false
      play()
    },
    dispose() {
      disposed = true
      stop()
      resizeObserver.disconnect()
      intersection.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerGone)
      window.removeEventListener('blur', onPointerGone)
      document.documentElement.removeEventListener('pointerleave', onPointerGone)
      root.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', options.onContextRestored)
      release()
    },
  }
}
