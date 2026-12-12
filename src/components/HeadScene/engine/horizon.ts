import {
  AlwaysDepth,
  BufferAttribute,
  BufferGeometry,
  type Color,
  HalfFloatType,
  LinearFilter,
  Matrix3,
  Matrix4,
  Mesh,
  NoBlending,
  type OrthographicCamera,
  ShaderMaterial,
  Vector2,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three'

/**
 * The backdrop: a black hole and its accretion disc. Each pixel's light path
 * is bent around the hole for real (a short geodesic march), which is what
 * wraps the far side of the disc up over the shadow and draws the thin photon
 * ring. It renders at half resolution into its own target: it sits behind the
 * head, slightly soft, and costs a quarter of the pixels. It is then copied
 * into the scene at the hole's depth, so the lens can focus on it.
 *
 * Alpha is the dive's exit: `uReveal` opens a transparent hole inside the
 * shadow, so the page behind the canvas shows through the event horizon.
 */

/** Renders at this fraction of the drawing buffer. */
const SCALE = 0.5
/** NDC depth the light source sits in front of the backdrop by: clear of rounding, behind all else. */
const LIGHT_NEARER = 2e-4

const vertex = /* glsl */ `
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const fragment = /* glsl */ `
precision highp float;

varying vec2 vNdc;

uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform vec3 uHolePos;
// World units per Schwarzschild radius.
uniform float uHoleScale;
// World → disc frame (the disc lies in the frame's XZ plane).
uniform mat3 uDiscFrame;
uniform float uTime;
uniform float uGain;
uniform vec2 uResolution;
// Transparent hole: centre in pixels (y up), radius in pixels.
uniform vec3 uReveal;
uniform vec3 uHot;
uniform vec3 uWarm;
uniform vec3 uCool;

const float DISC_INNER = 2.6;
const float DISC_OUTER = 5.8;
const float TAU = 6.2831853;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

// Value noise that wraps along x with the given period, so it tiles around the disc.
float ringNoise(vec2 p, float period) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float x0 = mod(i.x, period);
  float x1 = mod(i.x + 1.0, period);
  return mix(
    mix(hash21(vec2(x0, i.y)), hash21(vec2(x1, i.y)), f.x),
    mix(hash21(vec2(x0, i.y + 1.0)), hash21(vec2(x1, i.y + 1.0)), f.x),
    f.y
  );
}

// Streaks drawn out along the orbit: coarse around the ring, fine across it.
float streaks(float angle, float r) {
  float u = angle / TAU;
  float n = ringNoise(vec2(u * 9.0, r * 2.6), 9.0) * 0.5;
  n += ringNoise(vec2(u * 18.0, r * 6.5 + 7.0), 18.0) * 0.3;
  n += ringNoise(vec2(u * 54.0, r * 15.0 + 3.0), 54.0) * 0.2;
  return n;
}

// Light from the disc where a ray crosses it. rgb = emitted light, a = opacity.
vec4 disc(vec3 p, vec3 rayDir) {
  float r = length(p.xz);
  float inner = smoothstep(DISC_INNER, DISC_INNER + 0.5, r);
  float outer = 1.0 - smoothstep(DISC_OUTER * 0.45, DISC_OUTER, r);
  float body = inner * outer;
  if (body <= 0.0) return vec4(0.0);

  // Inner orbits run faster. Two offset phases cross-fade, so the shear never winds up.
  float angle = atan(p.z, p.x);
  float omega = 0.55 * pow(r / DISC_INNER, -1.5);
  float phase = fract(uTime / 16.0);
  float a = streaks(angle + omega * (phase - 0.5) * 16.0, r);
  float b = streaks(angle + omega * (fract(phase + 0.5) - 0.5) * 16.0 + 2.4, r);
  float grain = mix(a, b, abs(phase * 2.0 - 1.0));

  // Relativistic beaming: the side turning towards the camera is brighter and hotter.
  vec3 orbit = normalize(vec3(-p.z, 0.0, p.x));
  float beta = sqrt(0.5 / r);
  float doppler = sqrt(1.0 - beta * beta) / (1.0 - beta * dot(orbit, -rayDir));
  float heat = pow(DISC_INNER / r, 1.6) * doppler * doppler;

  vec3 colour = mix(uCool * 0.6, uWarm, smoothstep(0.0, 0.22, heat));
  colour = mix(colour, uHot, smoothstep(0.55, 1.7, heat));
  float density = body * (0.28 + 1.5 * grain * grain);
  float light = pow(DISC_INNER / r, 2.0) * pow(doppler, 1.3) * sqrt(max(0.0, 1.0 - 1.0 / r));
  return vec4(colour * light * density * 2.2, clamp(density * 0.75, 0.0, 1.0));
}

vec3 stars(vec3 dir) {
  vec3 g = dir * 46.0;
  vec3 id = floor(g);
  float h = hash31(id);
  vec3 offset = vec3(hash31(id + 3.1), hash31(id + 7.7), hash31(id + 11.3)) - 0.5;
  float d = length(fract(g) - 0.5 - offset * 0.6);
  float star = smoothstep(0.07, 0.0, d) * step(0.9, h);
  vec3 tint = mix(uCool, uHot, hash31(id + 19.0));
  return tint * star * (0.25 + 1.3 * hash31(id + 23.0));
}

void main() {
  vec4 far = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 worldDir = normalize(far.xyz / far.w - uCamPos);
  vec3 pos = uDiscFrame * (uCamPos - uHolePos) / uHoleScale;
  vec3 dir = uDiscFrame * worldDir;

  vec3 light = vec3(0.0);
  float through = 1.0;
  float captured = 0.0;

  // Rays that pass well clear of the disc are not worth marching.
  vec3 momentum = cross(pos, dir);
  float h2 = dot(momentum, momentum);
  if (h2 < 95.0) {
    vec3 vel = dir;
    for (int i = 0; i < 120; i++) {
      float r2 = dot(pos, pos);
      if (r2 < 1.0) {
        captured = 1.0;
        break;
      }
      if (r2 > 380.0 && dot(pos, vel) > 0.0) break;
      float r = sqrt(r2);
      float dt = min(1.6, r * mix(0.045, 0.12, smoothstep(2.0, 6.0, r)));
      // Schwarzschild null geodesic as a Newtonian orbit in an r⁻⁵ field.
      vel += -1.5 * h2 * pos / (r2 * r2 * r) * dt;
      vec3 next = pos + vel * dt;
      if (pos.y * next.y < 0.0) {
        vec3 hit = mix(pos, next, pos.y / (pos.y - next.y));
        vec4 d = disc(hit, normalize(vel));
        light += through * d.rgb;
        through *= 1.0 - d.a;
      }
      pos = next;
    }
    dir = normalize(vel);
  }

  vec3 colour = light * uGain;
  if (captured < 0.5) {
    // Deep space: near-black with a breath of colour, and a dusting of stars.
    vec3 sky = vec3(0.0035, 0.0035, 0.0052);
    sky += uCool * 0.012 * smoothstep(-0.2, 0.9, worldDir.y + 0.4 * worldDir.x);
    colour += through * (sky + stars(dir) * 0.55);
  }

  // The way out: a transparent hole that only ever opens inside the shadow.
  vec2 pixel = (vNdc * 0.5 + 0.5) * uResolution;
  float fromCentre = length(pixel - uReveal.xy);
  float feather = max(2.0, uReveal.z * 0.08);
  float open = captured * (1.0 - smoothstep(uReveal.z - feather, uReveal.z, fromCentre));
  open *= step(0.5, uReveal.z);
  // A rim of light where the opening meets the dark.
  colour += uHot * 0.5 * captured * step(0.5, uReveal.z) *
    exp(-pow((fromCentre - uReveal.z) / (feather * 0.9), 2.0));

  float alpha = 1.0 - open;
  gl_FragColor = vec4(colour * alpha, alpha);
}
`

const copyVertex = /* glsl */ `
varying vec2 vNdc;
uniform float uDepth;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, uDepth, 1.0);
}
`

const copyFragment = /* glsl */ `
varying vec2 vNdc;
uniform sampler2D tMap;
void main() {
  gl_FragColor = texture2D(tMap, vNdc * 0.5 + 0.5);
}
`

/**
 * The backdrop again as a light source: only what shines (the disc and the
 * photon ring; the sky drops out), with its range compressed so the beamed
 * side does not drown the rest. The light is then broken up around the hole
 * into uneven beams that drift past each other, as if it were getting out
 * through gaps in what is falling in: that is what gives the god rays their
 * separate shafts.
 */
const lightFragment = /* glsl */ `
varying vec2 vNdc;
uniform sampler2D tMap;
uniform vec2 uResolution;
// Centre of the hole in pixels (y up).
uniform vec3 uReveal;
uniform float uTime;

const float TAU = 6.2831853;

float hash11(float n) {
  return fract(sin(n * 127.1) * 43758.5453);
}

// Smooth noise around a circle: turn is 0–1, and a whole number of cells joins up.
float turnNoise(float turn, float cells, float seed) {
  float x = fract(turn) * cells;
  float i = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash11(mod(i, cells) + seed), hash11(mod(i + 1.0, cells) + seed), f);
}

void main() {
  vec2 uv = vNdc * 0.5 + 0.5;
  vec3 colour = texture2D(tMap, uv).rgb;
  float level = max(colour.r, max(colour.g, colour.b));
  vec3 light = colour * smoothstep(0.06, 0.3, level) / (0.25 + 1.6 * level);

  vec2 fromHole = uv * uResolution - uReveal.xy;
  float turn = atan(fromHole.y, fromHole.x) / TAU;
  float beams = 0.45 * turnNoise(turn + uTime * 0.006, 19.0, 1.0);
  beams += 0.35 * turnNoise(turn - uTime * 0.011, 43.0, 7.0);
  beams += 0.2 * turnNoise(turn + uTime * 0.004, 89.0, 13.0);
  beams = smoothstep(0.43, 0.66, beams);

  gl_FragColor = vec4(light * (0.04 + 2.6 * beams * beams), 1.0);
}
`

/** A single triangle covering the viewport. */
export function createScreenTriangle() {
  const geometry = new BufferGeometry()
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  )
  return geometry
}

export interface HorizonState {
  readonly invViewProj: Matrix4
  readonly camPos: Vector3
  readonly time: number
  /** Brightness of the disc. */
  readonly gain: number
  /** Transparent hole: centre in CSS pixels from the canvas's top-left, and radius. */
  readonly revealX: number
  readonly revealY: number
  readonly revealRadius: number
}

export interface Horizon {
  /** World position of the hole. */
  readonly position: Vector3
  /** World units per Schwarzschild radius. */
  readonly scale: number
  /** CSS size of the canvas and its device pixel ratio. */
  setSize(width: number, height: number, dpr: number): void
  /** Renders the backdrop into its own target. */
  render(renderer: WebGLRenderer, camera: OrthographicCamera, state: HorizonState): void
  /**
   * Draws the backdrop straight into the current render target, as seen from
   * somewhere other than the camera, and with no opening. `render` has to
   * follow before the next `blit`: this leaves its view behind.
   */
  renderFrom(
    renderer: WebGLRenderer,
    camera: OrthographicCamera,
    view: Pick<HorizonState, 'invViewProj' | 'camPos' | 'time' | 'gain'>,
  ): void
  /**
   * Draws the backdrop into the current render target, as a flat plane at
   * `depth` (NDC z, -1 near to 1 far). Draw it before anything else: it
   * overwrites whatever depth is there.
   */
  blit(renderer: WebGLRenderer, camera: OrthographicCamera, depth: number): void
  /**
   * The disc as a light source for god rays: its bright parts, drawn just in
   * front of the backdrop's depth (as of the last `blit`), so whatever stands
   * before the hole blocks it. It sits at the hole, which is where its rays
   * fan out from.
   */
  readonly light: Mesh
  dispose(): void
}

export function createHorizon(colours: { hot: Color; warm: Color; cool: Color }): Horizon {
  const position = new Vector3(0, 0.95, -7)
  const scale = 0.7
  const triangle = createScreenTriangle()
  const target = new WebGLRenderTarget(2, 2, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  })

  // Seen from just above its plane and rolled a little, so the disc cuts a diagonal.
  const tilt = new Matrix4().makeRotationX(0.3)
  const roll = new Matrix4().makeRotationZ(0.2)
  const discFrame = new Matrix3().setFromMatrix4(tilt.multiply(roll))

  const resolution = new Vector2(2, 2)
  const reveal = new Vector3()
  const invViewProj = new Matrix4()
  const camPos = new Vector3()
  const time = { value: 0 }
  const gain = { value: 1 }
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      uInvViewProj: { value: invViewProj },
      uCamPos: { value: camPos },
      uHolePos: { value: position },
      uHoleScale: { value: scale },
      uDiscFrame: { value: discFrame },
      uTime: time,
      uGain: gain,
      uResolution: { value: resolution },
      uReveal: { value: reveal },
      uHot: { value: colours.hot },
      uWarm: { value: colours.warm },
      uCool: { value: colours.cool },
    },
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
  })
  const mesh = new Mesh(triangle, material)
  mesh.frustumCulled = false

  const copyDepth = { value: 1 }
  const copyMaterial = new ShaderMaterial({
    vertexShader: copyVertex,
    fragmentShader: copyFragment,
    uniforms: { tMap: { value: target.texture }, uDepth: copyDepth },
    // Depth is only written while the depth test is on, so it is on and always passes.
    depthTest: true,
    depthFunc: AlwaysDepth,
    depthWrite: true,
    blending: NoBlending,
  })
  const copy = new Mesh(triangle, copyMaterial)
  copy.frustumCulled = false

  const lightDepth = { value: 1 }
  const lightMaterial = new ShaderMaterial({
    vertexShader: copyVertex,
    fragmentShader: lightFragment,
    uniforms: {
      tMap: { value: target.texture },
      uDepth: lightDepth,
      uResolution: { value: resolution },
      uReveal: { value: reveal },
      uTime: time,
    },
    blending: NoBlending,
  })
  const light = new Mesh(triangle, lightMaterial)
  light.frustumCulled = false
  light.position.copy(position)
  light.updateMatrix()

  let cssHeight = 1
  let pixelRatio = 1

  return {
    position,
    scale,
    light,
    setSize(width, height, dpr) {
      cssHeight = height
      pixelRatio = dpr * SCALE
      target.setSize(
        Math.max(2, Math.round(width * pixelRatio)),
        Math.max(2, Math.round(height * pixelRatio)),
      )
      resolution.set(target.width, target.height)
    },
    render(renderer, camera, state) {
      invViewProj.copy(state.invViewProj)
      camPos.copy(state.camPos)
      time.value = state.time
      gain.value = state.gain
      reveal.set(
        state.revealX * pixelRatio,
        (cssHeight - state.revealY) * pixelRatio,
        state.revealRadius * pixelRatio,
      )
      renderer.setRenderTarget(target)
      renderer.render(mesh, camera)
    },
    renderFrom(renderer, camera, view) {
      invViewProj.copy(view.invViewProj)
      camPos.copy(view.camPos)
      time.value = view.time
      gain.value = view.gain
      reveal.set(0, 0, 0)
      renderer.render(mesh, camera)
    },
    blit(renderer, camera, depth) {
      copyDepth.value = depth
      lightDepth.value = depth - LIGHT_NEARER
      renderer.render(copy, camera)
    },
    dispose() {
      triangle.dispose()
      material.dispose()
      copyMaterial.dispose()
      lightMaterial.dispose()
      target.dispose()
    },
  }
}
