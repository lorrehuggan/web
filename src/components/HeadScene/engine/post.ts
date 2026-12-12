import {
  BlendFunction,
  BloomEffect,
  DepthOfFieldEffect,
  Effect,
  EffectComposer,
  EffectPass,
  GodRaysEffect,
  KernelSize,
  NoiseEffect,
  Pass,
} from 'postprocessing'
import {
  type Color,
  HalfFloatType,
  type Mesh,
  type PerspectiveCamera,
  type Texture,
  Uniform,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three'

/**
 * Post-processing, on pmndrs `postprocessing`: the library that
 * react-postprocessing wraps, used directly because this scene is plain three.
 *
 * 1. The scene renders into the composer's multisampled half-float buffer
 *    (true HDR, clean edges).
 * 2. Depth of field: the lens holds the bust sharp, and the loose tiles and
 *    the black hole fall out of focus around it.
 * 3. God rays: the disc throws shafts of its own light out past the head, and
 *    whatever stands in front of the hole cuts shadows into them.
 * 4. The overlay (the callouts) is drawn over the finished picture, so neither
 *    the lens nor the rays touch it.
 * 5. One merged effect pass takes it all to the canvas:
 *    - bloom: the disc, the screens and the lit hardware glow;
 *    - the grade: a faint vignette, tone mapping, display gamma;
 *    - film grain;
 *    - the fade that ends the dive.
 *
 * Colour is premultiplied all the way and every effect carries alpha, so the
 * hole the dive opens in the backdrop reaches the canvas.
 */

/** World units either side of the focal plane that stay fully sharp: deep enough to hold the bust. */
const FOCUS_ZONE = 1.1
/** World units from the focal plane at which the blur reaches its full size. */
const FOCUS_RANGE = 7
/** Bloom starts at about the brightness of lit paper, so the head stays crisp, and ramps in above it. */
const BLOOM_THRESHOLD = 0.85
const BLOOM_SMOOTHING = 0.9
const BLOOM_INTENSITY = 1.5
const BLOOM_RADIUS = 0.82
const BLOOM_LEVELS = 7
/**
 * God rays. Each pixel gathers light along the line from itself to the hole:
 * `RAYS_DENSITY` is how much of that line it walks (the reach of a shaft),
 * `RAYS_DECAY` how fast the far end of the walk stops counting.
 */
const RAYS_SAMPLES = 72
const RAYS_DENSITY = 0.93
const RAYS_DECAY = 0.972
const RAYS_WEIGHT = 0.05
const RAYS_EXPOSURE = 3.2
/** HDR ceiling of the gathered light, so a shaft can glow without burning out. */
const RAYS_MAX = 0.7
/** How much of the rays shows over things in front of the hole: a haze, so the head stays crisp. */
const RAYS_IN_FRONT = 0.4
/** Distance from the hole, in picture heights, over which a shaft cools to its tail colour. */
const RAYS_TAIL_FROM = 0.1
const RAYS_TAIL_TO = 0.55
/** Grain strength. It is overlaid, so it sits in the mid-tones and leaves black (and the hole) clean. */
const GRAIN = 0.09

/**
 * The library's circle of confusion, with a zone that stays in focus. Its own
 * starts to blur right at the focal plane, and its blur spreads anything bright
 * that is even slightly soft: the callouts and the head's edges grew halos.
 * Same uniforms as `CircleOfConfusionMaterial`, plus `focusZone`.
 */
const lensFragment = /* glsl */ `
#include <packing>

uniform highp sampler2D depthBuffer;
uniform mat4 projectionMatrix;
uniform mat4 projectionMatrixInverse;
uniform float cameraNear;
uniform float cameraFar;
uniform float focusDistance;
uniform float focusRange;
uniform float focusZone;
varying vec2 vUv;

void main() {
  float depth = texture2D(depthBuffer, vUv).r;
  float viewZ = perspectiveDepthToViewZ(depth, cameraNear, cameraFar);
  vec4 clip = vec4(vec3(vUv, depth) * 2.0 - 1.0, 1.0);
  clip *= projectionMatrix[2][3] * viewZ + projectionMatrix[3][3];
  float fromFocus = length((projectionMatrixInverse * clip).xyz) - focusDistance;
  float size = smoothstep(focusZone, focusRange, abs(fromFocus));
  // r: nearer than the focal plane; g: further.
  gl_FragColor = vec4(size * step(fromFocus, 0.0), size * step(0.0, fromFocus), 0.0, 1.0);
}
`

const gradeFragment = /* glsl */ `
// ACES filmic curve (Narkowicz fit).
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 colour = max(inputColor.rgb, 0.0);
  vec2 q = uv - 0.5;
  colour *= 1.0 - 0.32 * smoothstep(0.35, 0.95, length(q * vec2(1.0, 0.9)) * 1.25);
  outputColor = vec4(pow(aces(colour), vec3(1.0 / 2.2)), inputColor.a);
}
`

const fadeFragment = /* glsl */ `
uniform float fade;

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  outputColor = inputColor * fade;
}
`

const raysFragment = /* glsl */ `
uniform sampler2D map;
uniform vec2 centre;
uniform vec3 tail;
uniform float backdrop;

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec3 rays = texture2D(map, uv).rgb;
  // A shaft leaves the disc in the disc's colour, then cools and thins towards its far end.
  float reach = length((uv - centre) * vec2(aspect, 1.0));
  float far = smoothstep(RAYS_TAIL_FROM, RAYS_TAIL_TO, reach);
  rays *= mix(vec3(1.0), tail, far) * (1.0 - 0.6 * far);
  // The light is behind the scene: held back on whatever stands in front of it.
  rays *= mix(RAYS_IN_FRONT, 1.0, step(backdrop, depth));
  // No alpha of their own, and none where the picture is open: the hole the dive opens stays clear.
  outputColor = vec4(rays * inputColor.a, 0.0);
}
`

/**
 * The library's god rays, lit by the black hole's disc. Added to the HDR
 * picture; its strength is the blend's opacity.
 */
class RaysEffect extends GodRaysEffect {
  /** Depth-buffer value of the backdrop. */
  readonly backdrop = new Uniform(1)

  constructor(camera: PerspectiveCamera, source: Mesh, tail: Color) {
    super(camera, source, {
      blendFunction: BlendFunction.ADD,
      samples: RAYS_SAMPLES,
      density: RAYS_DENSITY,
      decay: RAYS_DECAY,
      weight: RAYS_WEIGHT,
      exposure: RAYS_EXPOSURE,
      clampMax: RAYS_MAX,
      kernelSize: KernelSize.MEDIUM,
    })
    this.defines.set('RAYS_IN_FRONT', RAYS_IN_FRONT.toFixed(3))
    this.defines.set('RAYS_TAIL_FROM', RAYS_TAIL_FROM.toFixed(3))
    this.defines.set('RAYS_TAIL_TO', RAYS_TAIL_TO.toFixed(3))
    // Where the library has projected the light source to, in 0–1 across the picture.
    this.uniforms.set('centre', new Uniform(this.godRaysMaterial.lightPosition))
    this.uniforms.set('tail', new Uniform(tail))
    this.uniforms.set('backdrop', this.backdrop)
    this.setFragmentShader(raysFragment)
  }
}

/** Vignette, tone mapping and display gamma: HDR in, display-ready colour out. */
class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', gradeFragment, { blendFunction: BlendFunction.SRC })
  }
}

/** Scales colour and alpha together, which fades a premultiplied picture out. */
class FadeEffect extends Effect {
  readonly amount = new Uniform(1)

  constructor() {
    super('FadeEffect', fadeFragment, { blendFunction: BlendFunction.SRC })
    this.uniforms.set('fade', this.amount)
  }
}

/** Draws the scene into the composer's buffer, in place of the library's single-scene `RenderPass`. */
class ScenePass extends Pass {
  private readonly draw: () => void

  constructor(draw: () => void) {
    super('ScenePass')
    this.draw = draw
    this.needsSwap = false
    // The later passes read depth from a copy the composer takes after this one.
    this.needsDepthBlit = true
  }

  override render(renderer: WebGLRenderer, inputBuffer: WebGLRenderTarget) {
    renderer.setRenderTarget(inputBuffer)
    renderer.clear(true, true, false)
    this.draw()
  }
}

/** Draws over the picture so far, handing the drawing the scene's depth to test against. */
class OverlayPass extends Pass {
  private readonly draw: PostOptions['drawOverlay']
  private depth: Texture | null = null

  constructor(draw: PostOptions['drawOverlay']) {
    super('OverlayPass')
    this.draw = draw
    this.needsSwap = false
    this.needsDepthTexture = true
  }

  override setDepthTexture(depthTexture: Texture) {
    this.depth = depthTexture
  }

  override render(renderer: WebGLRenderer, inputBuffer: WebGLRenderTarget) {
    if (!this.depth) return
    renderer.setRenderTarget(inputBuffer)
    this.draw(this.depth, inputBuffer.width, inputBuffer.height)
  }
}

export interface PostOptions {
  /**
   * Renders the scene. Called with the HDR buffer bound and cleared; it has to
   * write depth for everything the lens should see.
   */
  readonly drawScene: () => void
  /**
   * Renders what the lens should leave alone, over the focused picture. The
   * depth buffer bound here is not the scene's: test against `depth` (the
   * scene's, `width` × `height` pixels) by hand.
   */
  readonly drawOverlay: (depth: Texture, width: number, height: number) => void
  /**
   * What the god rays shine from: a mesh that draws the light and sits where
   * the rays fan out from. It is tested against the scene's depth, so it has
   * to lie behind whatever should cast shadows into the rays.
   */
  readonly raysSource: Mesh
  /** The colour the rays cool towards at their far end, as a multiplier. */
  readonly raysTail: Color
}

export interface PostFrame {
  /** Seconds since the last frame. */
  readonly dt: number
  /** Distance from the camera to what is in focus, in world units. */
  readonly focus: number
  /**
   * Radius of the blur on whatever is furthest out of focus, in device pixels.
   * 0 switches the depth of field off, and saves its passes.
   */
  readonly blur: number
  /** Strength of the god rays. 0 switches them off, and saves their passes. */
  readonly rays: number
  /** NDC depth of the backdrop the rays shine from; they are held back on anything nearer. */
  readonly backdrop: number
  /** 1 = the picture as it is; 0 = faded out. */
  readonly fade: number
}

export interface Post {
  /** Call after the renderer's size or pixel ratio changes, with its CSS size. */
  resize(width: number, height: number): void
  /** Draws the scene, runs the effects and puts the result on the canvas. */
  render(frame: PostFrame): void
  dispose(): void
}

export function createPost(
  renderer: WebGLRenderer,
  camera: PerspectiveCamera,
  options: PostOptions,
): Post {
  const composer = new EffectComposer(renderer, {
    frameBufferType: HalfFloatType,
    multisampling: 4,
  })

  const depthOfField = new DepthOfFieldEffect(camera, { focusRange: FOCUS_RANGE })
  const lens = depthOfField.cocMaterial
  lens.uniforms.focusZone = new Uniform(FOCUS_ZONE)
  lens.fragmentShader = lensFragment
  lens.needsUpdate = true
  const rays = new RaysEffect(camera, options.raysSource, options.raysTail)
  const bloom = new BloomEffect({
    // Added, not screened: the buffer is HDR, and screen blending assumes 0–1.
    blendFunction: BlendFunction.ADD,
    mipmapBlur: true,
    luminanceThreshold: BLOOM_THRESHOLD,
    luminanceSmoothing: BLOOM_SMOOTHING,
    intensity: BLOOM_INTENSITY,
    radius: BLOOM_RADIUS,
    levels: BLOOM_LEVELS,
  })
  const grade = new GradeEffect()
  const grain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY })
  grain.blendMode.opacity.value = GRAIN
  const fade = new FadeEffect()

  // Merged in this order into a single full-screen shader.
  const finish = new EffectPass(camera, bloom, grade, grain, fade)
  // The grade has already taken the picture to display space.
  finish.encodeOutput = false

  composer.addPass(new ScenePass(options.drawScene))
  const lensPass = new EffectPass(camera, depthOfField)
  composer.addPass(lensPass)
  const raysPass = new EffectPass(camera, rays)
  composer.addPass(raysPass)
  composer.addPass(new OverlayPass(options.drawOverlay))
  composer.addPass(finish)

  return {
    resize(width, height) {
      composer.setSize(width, height, false)
    },
    render(frame) {
      lensPass.enabled = frame.blur > 0
      lens.focusDistance = frame.focus
      depthOfField.bokehScale = frame.blur
      raysPass.enabled = frame.rays > 0
      rays.blendMode.opacity.value = frame.rays
      // Just in front of the backdrop in the depth buffer's 0–1, clear of rounding.
      rays.backdrop.value = frame.backdrop * 0.5 + 0.5 - 5e-5
      fade.amount.value = frame.fade
      composer.render(frame.dt)
    },
    dispose() {
      composer.dispose()
    },
  }
}
