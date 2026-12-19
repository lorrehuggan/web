/**
 * The hero panel's gradient as a fragment shader: a sheet of iridescent satin
 * drifting in a slow current.
 *
 * - Colour is a mesh gradient. Seven colour points wander on their own slow
 *   paths and are blended in OKLab, so the mixes between violet, pink, coral
 *   and gold stay saturated instead of greying out in between.
 * - Form is a height field of long, soft folds that drape and re-form over
 *   time (3D simplex noise, with time as the third axis, so shapes evolve in
 *   place rather than sliding across).
 * - The folds are lit: a wrapped diffuse term tints the troughs towards deep
 *   indigo, and a broad satin sheen plus a tighter highlight catch the
 *   crests, with a faint thin-film hue shift that follows the surface angle.
 *   The colour field is also refracted slightly by the surface, so hues bend
 *   around each fold.
 *
 * It answers touch. A press drops a ripple into the cloth: a damped ring wave
 * added to the height field, so the satin's own lighting and refraction draw
 * it. Holding pinches the satin: the cloth around the pointer gathers towards
 * it, lifts to a soft peak and creases radially, tightening the longer the
 * hold lasts, and follows the pointer if it drags. Letting go snaps the cloth
 * back on an underdamped spring and sends out a ripple sized to the pinch.
 * Ripple fronts and the pinch's tension also pull the TV pass's RGB guns
 * apart.
 *
 * The satin renders at reduced resolution into a texture. A second, cheap
 * pass composites it at device resolution under an old-TV finish: animated
 * grain stepped at 24 fps, fine scanlines, a slow rolling hum bar, flicker, a
 * hair of RGB misregistration and a soft vignette.
 *
 * Plain WebGL (GLSL ES 1.00), so it runs on WebGL1 and WebGL2 alike.
 */

const VERTEX = /* glsl */ `
attribute vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`

const POINT_COUNT = 7
/** Ripples that can run at once; a new one replaces the oldest. */
const RIPPLE_COUNT = 8
/** Seconds a ripple runs before its slot reads as empty. */
const RIPPLE_LIFE = 4

/**
 * Ripple and pinch state, shared by both passes. Positions are panel
 * fractions, y down, like uPoints.
 */
const INTERACTION = /* glsl */ `
#define RIPPLE_COUNT ${RIPPLE_COUNT}
#define RIPPLE_LIFE ${RIPPLE_LIFE.toFixed(1)}

uniform vec4 uRipples[RIPPLE_COUNT]; // xy: centre; z: start, shader seconds; w: strength (0 = empty)
uniform vec3 uPinch; // xy: centre; z: amount (0 at rest, ~1 fully pinched, < 0 on the rebound)

// Panel fractions (y down) to the satin's square-scaled surface space.
vec2 toSurface(vec2 uv, float aspect) {
  return (uv - 0.5) * vec2(aspect, 1.0) * 1.9;
}

// A ripple at surface point p: x is the signed distance from its front, y its
// envelope (0 once spent). The front races out and then slows, as if through
// heavy cloth, and the wave packet widens and fades as it goes.
vec2 rippleAt(vec2 p, vec4 r, float t, float aspect) {
  float age = t - r.z;
  if (r.w <= 0.0 || age < 0.0 || age > RIPPLE_LIFE) return vec2(0.0);
  float d = length(p - toSurface(r.xy, aspect));
  float x = d - 2.6 * (1.0 - exp(-age * 0.85));
  float width = 0.1 + 0.16 * age;
  float envelope = exp(-(x * x) / (width * width))
    * exp(-age * 1.05)
    * smoothstep(0.0, 0.05, age)
    / (1.0 + 1.2 * d);
  return vec2(x, envelope * r.w);
}
`

const SATIN = /* glsl */ `
precision highp float;

#define POINT_COUNT ${POINT_COUNT}

uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uColors[POINT_COUNT]; // OKLab
uniform vec2 uPoints[POINT_COUNT]; // resting positions, panel fractions, y down
${INTERACTION}

// --- 3D simplex noise (Ashima Arts / Stefan Gustavson, MIT) ----------------

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 10.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
            i.z + vec4(0.0, i1.z, i2.z, 1.0))
          + i.y + vec4(0.0, i1.y, i2.y, 1.0))
          + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.5 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 105.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

// --- colour ---------------------------------------------------------------

vec3 oklabToLinear(vec3 c) {
  float l = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  return vec3(
     4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  );
}

vec3 linearToSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// --- the satin ------------------------------------------------------------

// Long folds running diagonally, bent and re-formed by slow noise; then the
// pinch and any ripples on top.
float height(vec2 p, float t, float aspect) {
  // The pinch gathers cloth towards its centre: the surface is sampled further
  // out there, so the folds bunch up around the pointer. On the rebound (a
  // negative amount) the same warp spreads them out instead.
  float amount = uPinch.z;
  vec2 dp = p - toSurface(uPinch.xy, aspect);
  float pr2 = dot(dp, dp);
  p += dp * amount * 0.9 * exp(-pr2 / 0.35);

  vec2 q = p + 0.28 * vec2(
    snoise(vec3(p * 0.55, t * 0.03)),
    snoise(vec3(p * 0.55 + 11.7, t * 0.03))
  );
  float bend = snoise(vec3(q * 0.35 + 4.1, t * 0.022));
  // Primary drape, and a finer secondary drape at a crossing angle.
  float a = dot(q, vec2(0.62, 0.78)) * 5.2 + 2.6 * bend + t * 0.09;
  float b = dot(q, vec2(-0.35, 0.94)) * 8.0 + 1.8 * bend - t * 0.07;
  // Rounded crests, slightly pinched troughs, the way cloth hangs.
  float folds = sin(a + 0.35 * sin(a));
  float creases = sin(b + 0.5 * sin(b));
  float swell = snoise(vec3(q * 0.9 - 7.3, t * 0.04));
  float h = folds * 0.72 + creases * 0.13 + swell * 0.22;

  if (amount != 0.0) {
    // Lifted to a soft peak under the pointer, a broad tent with a tighter tip.
    float pr = sqrt(pr2 + 0.0004);
    h += amount * (0.55 * exp(-pr / 0.4) + 0.22 * exp(-pr2 / 0.012));
    // Gathered cloth creases radially into the point it hangs from: a few
    // long, uneven folds, bent by the slow noise so no two match. Only while
    // pulled; on the rebound the cloth just relaxes.
    float angle = atan(dp.y, dp.x + 1e-5);
    float spoke = angle * 6.0 + 2.4 * bend + 0.9 * sin(angle * 2.0 + 1.3) + pr * 3.0;
    float radial = sin(spoke + 0.35 * sin(spoke));
    float reach = exp(-pr / (0.45 + 0.25 * sin(angle * 3.0 + bend * 2.0)));
    h += max(amount, 0.0) * 0.17 * radial * smoothstep(0.04, 0.3, pr) * reach;
  }

  // Ripples press in at their centre and ring outwards.
  for (int i = 0; i < RIPPLE_COUNT; i++) {
    vec2 r = rippleAt(p, uRipples[i], t, aspect);
    h -= 0.3 * r.y * cos(r.x * 13.0);
  }
  return h;
}

// Mesh gradient: each colour point drifts on its own Lissajous path and the
// colours are weighted by inverse distance, mixed in OKLab. Chroma is averaged
// on its own and restored after the mix, so near-complementary neighbours
// (violet and gold) meet through a vivid hue instead of greying out.
vec3 mesh(vec2 uv, float aspect, float t) {
  vec3 sum = vec3(0.0);
  float chroma = 0.0;
  float total = 0.0;
  for (int i = 0; i < POINT_COUNT; i++) {
    float k = float(i);
    vec2 drift = vec2(
      sin(t * (0.071 + 0.013 * k) + k * 1.7),
      cos(t * (0.059 + 0.011 * k) + k * 2.9)
    ) * vec2(0.16, 0.13);
    vec2 d = (uv - uPoints[i] - drift) * vec2(aspect, 1.0);
    float w = 1.0 / pow(dot(d, d) + 0.002, 2.0);
    sum += uColors[i] * w;
    chroma += length(uColors[i].yz) * w;
    total += w;
  }
  vec3 lab = sum / total;
  lab.yz *= (chroma / total) / max(length(lab.yz), 0.02);
  return lab;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  uv.y = 1.0 - uv.y; // CSS orientation: y grows downward
  float aspect = uResolution.x / uResolution.y;
  float t = uTime;

  // Surface space is square-scaled so folds keep their proportions.
  vec2 p = toSurface(uv, aspect);

  // Surface normal by central differences.
  float e = 0.004;
  float h = height(p, t, aspect);
  float hx = height(p + vec2(e, 0.0), t, aspect);
  float hy = height(p + vec2(0.0, e), t, aspect);
  float relief = 0.16;
  vec3 n = normalize(vec3(-(hx - h) / e * relief, (hy - h) / e * relief, 1.0));

  // Colour, refracted a little by the surface and swept by a slow current.
  vec2 current = 0.06 * vec2(
    snoise(vec3(uv * 1.3, t * 0.03 + 20.0)),
    snoise(vec3(uv * 1.3 + 5.0, t * 0.03 + 20.0))
  );
  // The pinch draws the surrounding colours in towards the pointer too.
  vec2 du = uv - uPinch.xy;
  vec2 gather = du * uPinch.z * 0.3 * exp(-dot(du * vec2(aspect, 1.0), du * vec2(aspect, 1.0)) / 0.12);
  vec3 lab = mesh(uv + current + n.xy * 0.05 + gather, aspect, t);
  lab.yz *= 1.12; // a touch more chroma than the flat palette
  vec3 base = oklabToLinear(lab);

  // Light from the upper right, slightly in front.
  vec3 L = normalize(vec3(0.45, 0.55, 0.75));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 H = normalize(L + V);
  float ndl = dot(n, L);
  float ndh = max(dot(n, H), 0.0);

  // Diffuse relative to the flat sheet, applied in OKLab: where the cloth lies
  // flat the palette shows true. Flanks turned from the light lose lightness
  // and turn in hue, so gold deepens to ember and pink to magenta rather than
  // going brown; flanks turned towards it lift and soften.
  float lit = clamp((ndl - L.z) * 2.4, -1.0, 1.0);
  float dark = smoothstep(0.0, 1.0, -lit);
  float bright = smoothstep(0.0, 1.0, lit);
  vec3 shaded = lab;
  shaded.x *= 1.0 - 0.3 * dark + 0.09 * bright;
  float turn = -0.5 * dark; // radians: yellow → ember, pink → magenta, violet → indigo
  shaded.yz = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * shaded.yz;
  shaded.yz *= 1.0 - 0.05 * dark - 0.14 * bright;
  vec3 col = oklabToLinear(shaded);

  // Satin: a broad soft sheen and a tighter highlight on the crests, both
  // with a faint thin-film shift in hue as the surface turns.
  vec3 film = 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + dot(n.xy, vec2(1.8, 1.1)) + 0.1 * t * 0.05));
  vec3 sheenTint = mix(vec3(1.0), film, 0.45);
  float sheen = pow(ndh, 6.0) * 0.16 + pow(ndh, 28.0) * 0.22;
  col += sheen * sheenTint * mix(vec3(1.0), base * 1.6, 0.4);

  // Light passing through the fold flanks: deepens and saturates the colour
  // there rather than greying it, so shadows stay luminous.
  float rim = pow(1.0 - n.z, 1.5);
  col = mix(col, base * base * 1.5, clamp(rim * 1.2, 0.0, 0.3));

  vec3 srgb = linearToSrgb(col);

  // Dither away banding before 8-bit output.
  srgb += (hash(gl_FragCoord.xy + fract(t * 7.0) * 61.0) - 0.5) / 255.0;

  gl_FragColor = vec4(srgb, 1.0);
}
`

const TV = /* glsl */ `
precision highp float;

uniform sampler2D uScene;
uniform vec2 uResolution; // device pixels
uniform float uPixelRatio; // device pixels per CSS pixel
uniform float uTime; // seconds
uniform float uFrame; // grain frame, stepped at GRAIN_FPS
${INTERACTION}

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec2 css = gl_FragCoord.xy / uPixelRatio;
  float y = 1.0 - uv.y; // CSS orientation: y grows downward

  float aspect = uResolution.x / uResolution.y;

  // RGB guns slightly out of register: red and blue pulled apart sideways,
  // further where the pinch has the picture under strain.
  vec2 du = (vec2(uv.x, y) - uPinch.xy) * vec2(aspect, 1.0);
  float strain = max(uPinch.z, 0.0) * exp(-dot(du, du) / 0.08);
  vec2 split = vec2(0.7 * uPixelRatio / uResolution.x * (1.0 + 2.5 * strain), 0.0);

  // Ripple fronts kick the guns apart radially as they pass.
  vec2 p = toSurface(vec2(uv.x, y), aspect);
  vec2 kick = vec2(0.0);
  for (int i = 0; i < RIPPLE_COUNT; i++) {
    vec4 r = uRipples[i];
    vec2 w = rippleAt(p, r, uTime, aspect);
    vec2 away = p - toSurface(r.xy, aspect);
    kick += away / (length(away) + 1e-3) * w.y;
  }
  split += vec2(kick.x / aspect, -kick.y) * 0.0035;

  vec3 col = vec3(
    texture2D(uScene, uv + split).r,
    texture2D(uScene, uv).g,
    texture2D(uScene, uv - split).b
  );

  // Hum bar: a soft brighter band rolling slowly down the screen.
  float roll = fract(y * 0.75 - uTime * 0.045);
  float bar = smoothstep(0.0, 0.18, roll) * smoothstep(0.42, 0.18, roll);
  col *= 1.0 + 0.045 * bar;

  // Scanlines every 3 CSS pixels, soft-profiled so they never alias.
  float line = 0.5 + 0.5 * cos(css.y * 6.28318 / 3.0);
  col *= 1.0 - 0.075 * line;

  // Grain: one cell per CSS pixel, new every frame. Two hashes give a
  // triangular spread (fewer harsh outliers); a little per-channel noise adds
  // the colour speckle of analogue static. Stronger in the darks, like film.
  vec2 cell = floor(css);
  vec2 seed = cell + uFrame * vec2(17.31, 41.77);
  float grain = (hash(seed) + hash(seed * 1.37 + 9.1)) * 0.5 - 0.5;
  vec3 speckle = vec3(hash(seed + 3.3), hash(seed + 7.7), hash(seed + 5.5)) - 0.5;
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col += grain * (0.2 - 0.08 * luma) + speckle * 0.035;

  // Flicker: the whole picture breathes a fraction from frame to frame.
  col *= 1.0 + (hash(vec2(uFrame, 3.17)) - 0.5) * 0.03;

  // Vignette: the tube's corners fall off a little.
  vec2 v = uv - 0.5;
  col *= 1.0 - 0.32 * dot(v, v);

  gl_FragColor = vec4(col, 1.0);
}
`

/**
 * The mesh's colour points: the site palette, each placed where that
 * colour glows in the static gradient. Positions are panel fractions, y down.
 */
const POINTS: readonly { readonly color: string; readonly at: readonly [number, number] }[] = [
  { color: '#7b40b8', at: [0.1, 0.3] }, // deep plum violet, left
  { color: '#85bafc', at: [0.02, 0.98] }, // sky periwinkle, rising bottom left
  { color: '#e771be', at: [0.45, 0.08] }, // coral rose, top middle
  { color: '#b489f7', at: [0.58, 0.6] }, // orchid violet, centre
  { color: '#fb7842', at: [1.1, -0.08] }, // warm tangerine, off the corner so only a spark shows
  { color: '#b489f7', at: [1.0, 0.45] }, // orchid violet, right
  { color: '#7b40b8', at: [0.82, 0.98] }, // deep plum violet, bottom right
]

/** Speed of the flow, in shader seconds per real second. */
const SPEED = 1
/**
 * Satin render scale relative to device pixels (DPR capped at 1.5). The
 * surface is smooth and the TV pass adds the fine detail, so three quarters
 * resolution keeps the highlights crisp for a little over half the work.
 */
const SATIN_SCALE = 0.75
const SATIN_MAX_DPR = 1.5
/** The TV pass runs at device resolution, capped here. */
const TV_MAX_DPR = 2
/** Grain refresh rate: film's 24 fps reads as analogue; 60 reads as digital fizz. */
const GRAIN_FPS = 24
/** Start partway into the flow so the first frame is already draped. */
const DEFAULT_START = 30
/** Seconds a press must last before it becomes a pinch, so a click only ripples. */
const HOLD_DELAY = 0.16
/** Strength of the ripple a press drops. */
const PRESS_RIPPLE = 1
/**
 * The pinch amount is a spring. While held it is near critically damped and
 * soft, so the tension builds over a second or so; once let go it is stiff and
 * underdamped, so the cloth snaps back past flat and settles in a few wobbles.
 */
const HOLD_SPRING = { stiffness: 5, damping: 4.5 }
const RELEASE_SPRING = { stiffness: 160, damping: 9 }
/** How quickly the pinch centre follows a dragging pointer (per second). */
const PINCH_FOLLOW = 10
/** Below this amount a release snaps back without sending out a ripple. */
const RELEASE_RIPPLE_MIN = 0.15

function srgbChannelToLinear(channel: number) {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function srgbToOklab(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16)
  const r = srgbChannelToLinear((value >> 16) & 255)
  const g = srgbChannelToLinear((value >> 8) & 255)
  const b = srgbChannelToLinear(value & 255)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

export interface PanelShaderOptions {
  /** Draw one still frame instead of animating. */
  readonly still?: boolean
  /** Shader time of the first frame, in seconds. */
  readonly startTime?: number
  /** Called once the first frame is on the canvas. */
  readonly onFirstFrame?: () => void
}

export interface PanelShaderHandle {
  setStill(still: boolean): void
  /**
   * Pointer pressed at (x, y), in panel fractions with y down: drops a ripple,
   * and becomes a pinch if held. Ignored while still.
   */
  press(x: number, y: number): void
  /** The pressed pointer moved to (x, y); the pinch follows it. */
  drag(x: number, y: number): void
  /** The pointer let go: the pinch snaps back and rings out. */
  release(): void
  /** The press was taken over (by scrolling, say): let the pinch go quietly. */
  cancel(): void
  destroy(): void
}

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('Could not create shader')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(`Shader compile failed: ${log ?? 'unknown error'}`)
  }
  return shader
}

/**
 * Starts the shader on `canvas`. Returns null when WebGL is unavailable, so
 * the caller can keep the CSS gradient.
 */
export function createPanelShader(
  canvas: HTMLCanvasElement,
  options: PanelShaderOptions = {},
): PanelShaderHandle | null {
  const gl = canvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: 'low-power',
  })
  if (!gl) return null

  const colors = new Float32Array(POINTS.flatMap((point) => srgbToOklab(point.color)))
  const points = new Float32Array(POINTS.flatMap((point) => point.at))

  interface Pass {
    readonly program: WebGLProgram
    readonly uniform: (name: string) => WebGLUniformLocation | null
  }

  let satin: Pass | null = null
  let tv: Pass | null = null
  let buffer: WebGLBuffer | null = null
  let target: WebGLTexture | null = null
  let framebuffer: WebGLFramebuffer | null = null
  let targetWidth = 0
  let targetHeight = 0

  const link = (source: string): Pass => {
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX)
    const fragment = compile(gl, gl.FRAGMENT_SHADER, source)
    const program = gl.createProgram()
    if (!program) throw new Error('Could not create program')
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.bindAttribLocation(program, 0, 'aPosition')
    gl.linkProgram(program)
    gl.deleteShader(vertex)
    gl.deleteShader(fragment)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`Program link failed: ${gl.getProgramInfoLog(program) ?? 'unknown error'}`)
    }
    return { program, uniform: (name) => gl.getUniformLocation(program, name) }
  }

  const setup = () => {
    satin = link(SATIN)
    tv = link(TV)

    gl.useProgram(satin.program)
    gl.uniform3fv(satin.uniform('uColors'), colors)
    gl.uniform2fv(satin.uniform('uPoints'), points)
    gl.useProgram(tv.program)
    gl.uniform1i(tv.uniform('uScene'), 0)

    // One oversized triangle covers the viewport; both passes share it.
    buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

    // The satin's render target, sampled bilinearly by the TV pass.
    target = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, target)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    framebuffer = gl.createFramebuffer()
    targetWidth = 0
    targetHeight = 0
  }

  try {
    setup()
  } catch (error) {
    console.warn('[PanelShader]', error)
    return null
  }

  let still = options.still ?? false
  let visible = true
  let frame = 0
  let lost = false
  let firstFrameSent = false
  let elapsed = 0
  let last = performance.now()
  const start = options.startTime ?? DEFAULT_START
  const shaderTime = () => start + elapsed * SPEED

  // Ripples as (x, y, start, strength), a ring buffer the shaders read whole.
  const ripples = new Float32Array(RIPPLE_COUNT * 4)
  let nextRipple = 0
  const addRipple = (x: number, y: number, strength: number) => {
    ripples.set([x, y, shaderTime(), strength], nextRipple * 4)
    nextRipple = (nextRipple + 1) % RIPPLE_COUNT
  }

  const pinch = {
    x: 0.5,
    y: 0.5,
    pointerX: 0.5,
    pointerY: 0.5,
    amount: 0,
    velocity: 0,
    pressed: false,
    pressedAt: 0,
  }

  const resetPinch = () => {
    pinch.pressed = false
    pinch.amount = 0
    pinch.velocity = 0
  }

  // Advance the pinch by dt real seconds.
  const step = (dt: number) => {
    const holding = pinch.pressed && elapsed - pinch.pressedAt >= HOLD_DELAY
    const goal = holding ? 1 : 0
    const { stiffness, damping } = pinch.pressed ? HOLD_SPRING : RELEASE_SPRING
    // Semi-implicit Euler in small substeps keeps the stiff release spring stable.
    const substeps = Math.ceil(dt * 240)
    const h = dt / Math.max(1, substeps)
    for (let i = 0; i < substeps; i++) {
      pinch.velocity += (stiffness * (goal - pinch.amount) - damping * pinch.velocity) * h
      pinch.amount += pinch.velocity * h
    }
    if (!pinch.pressed && Math.abs(pinch.amount) < 1e-4 && Math.abs(pinch.velocity) < 1e-3) {
      pinch.amount = 0
      pinch.velocity = 0
    }
    const follow = 1 - Math.exp(-dt * PINCH_FOLLOW)
    pinch.x += (pinch.pointerX - pinch.x) * follow
    pinch.y += (pinch.pointerY - pinch.y) * follow
  }

  const resize = () => {
    const dpr = window.devicePixelRatio || 1
    const tvScale = Math.min(dpr, TV_MAX_DPR)
    const width = Math.max(1, Math.round(canvas.clientWidth * tvScale))
    const height = Math.max(1, Math.round(canvas.clientHeight * tvScale))
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }

    const satinScale = Math.min(dpr, SATIN_MAX_DPR) * SATIN_SCALE
    const satinWidth = Math.max(1, Math.round(canvas.clientWidth * satinScale))
    const satinHeight = Math.max(1, Math.round(canvas.clientHeight * satinScale))
    if (satinWidth !== targetWidth || satinHeight !== targetHeight) {
      targetWidth = satinWidth
      targetHeight = satinHeight
      gl.bindTexture(gl.TEXTURE_2D, target)
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        satinWidth,
        satinHeight,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null,
      )
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0)
    }
  }

  const draw = () => {
    if (lost || !satin || !tv) return
    resize()
    const time = shaderTime()

    // Pass 1: the satin, into the reduced-resolution target.
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.viewport(0, 0, targetWidth, targetHeight)
    gl.useProgram(satin.program)
    gl.uniform2f(satin.uniform('uResolution'), targetWidth, targetHeight)
    gl.uniform1f(satin.uniform('uTime'), time)
    gl.uniform4fv(satin.uniform('uRipples'), ripples)
    gl.uniform3f(satin.uniform('uPinch'), pinch.x, pinch.y, pinch.amount)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    // Pass 2: the TV finish, at device resolution onto the canvas.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.useProgram(tv.program)
    gl.bindTexture(gl.TEXTURE_2D, target)
    gl.uniform2f(tv.uniform('uResolution'), canvas.width, canvas.height)
    gl.uniform1f(tv.uniform('uPixelRatio'), canvas.width / Math.max(1, canvas.clientWidth))
    gl.uniform1f(tv.uniform('uTime'), time)
    gl.uniform1f(tv.uniform('uFrame'), Math.floor(elapsed * GRAIN_FPS))
    gl.uniform4fv(tv.uniform('uRipples'), ripples)
    gl.uniform3f(tv.uniform('uPinch'), pinch.x, pinch.y, pinch.amount)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    if (!firstFrameSent) {
      firstFrameSent = true
      options.onFirstFrame?.()
    }
  }

  const tick = (now: number) => {
    // Clamp the step so a backgrounded tab resumes smoothly instead of jumping.
    const dt = Math.min(now - last, 100) / 1000
    elapsed += dt
    last = now
    step(dt)
    draw()
    frame = requestAnimationFrame(tick)
  }

  const play = () => {
    if (frame || still || !visible || lost) return
    last = performance.now()
    frame = requestAnimationFrame(tick)
  }

  const stop = () => {
    cancelAnimationFrame(frame)
    frame = 0
  }

  const sync = () => {
    if (still || !visible) {
      stop()
      draw()
    } else {
      play()
    }
  }

  const resizeObserver = new ResizeObserver(() => {
    if (!frame) draw()
  })
  resizeObserver.observe(canvas)

  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? true
    sync()
  })
  intersection.observe(canvas)

  const onLost = (event: Event) => {
    event.preventDefault()
    lost = true
    stop()
  }
  const onRestored = () => {
    lost = false
    try {
      setup()
      sync()
    } catch (error) {
      console.warn('[PanelShader]', error)
    }
  }
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onRestored)

  sync()

  return {
    setStill(next) {
      still = next
      if (still) {
        ripples.fill(0)
        resetPinch()
      }
      sync()
    },
    press(x, y) {
      if (still || lost) return
      pinch.pressed = true
      pinch.pressedAt = elapsed
      pinch.pointerX = x
      pinch.pointerY = y
      // A fresh pinch starts where the pointer is; one still rebounding stays
      // put and is pulled over by the follow.
      if (pinch.amount === 0) {
        pinch.x = x
        pinch.y = y
      }
      addRipple(x, y, PRESS_RIPPLE)
    },
    drag(x, y) {
      if (!pinch.pressed) return
      pinch.pointerX = x
      pinch.pointerY = y
    },
    release() {
      if (!pinch.pressed) return
      pinch.pressed = false
      if (pinch.amount > RELEASE_RIPPLE_MIN) {
        addRipple(pinch.x, pinch.y, 0.5 + pinch.amount)
      }
    },
    cancel() {
      pinch.pressed = false
    },
    destroy() {
      stop()
      resizeObserver.disconnect()
      intersection.disconnect()
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      // Free our resources but keep the context alive: React StrictMode
      // remounts on the same canvas, and getContext would return a lost one.
      if (satin) gl.deleteProgram(satin.program)
      if (tv) gl.deleteProgram(tv.program)
      if (buffer) gl.deleteBuffer(buffer)
      if (target) gl.deleteTexture(target)
      if (framebuffer) gl.deleteFramebuffer(framebuffer)
      satin = null
      tv = null
    },
  }
}
