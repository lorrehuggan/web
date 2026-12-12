import { ATLAS, DESIGN_PX, DOT_GLYPH, MAX_RINGS } from './layout'

export const MAX_RIPPLES = 16
export const RIPPLE = { duration: 1.8, reach: 1.6, band: 0.85, push: 0.045, grow: 0.5 } as const
/** Pointer hover: radius of the dot-crumble circle in design units (view is 2 units tall). */
export const MOUSE_RADIUS = 0.35

const f = (n: number) => n.toFixed(6)

/**
 * One unit quad per glyph. Everything that moves is computed here: spin,
 * gather, ripples, shake, crumble-to-dot (pointer, flicker, dive hole) and
 * the tangent rotation. Positions are in design space (y up), then mapped to
 * CSS pixels with `uCenter` and `uScale`.
 */
export const vertex = /* glsl */ `#version 300 es
precision highp float;

in vec2 position;
in vec4 aShape; // radius, theta0, speed, ring
in vec4 aGlyph; // glyph, size (design units), seed, kind (0 letter, 1 dot, 2 centre)

uniform float uTime;
uniform float uClock;
uniform vec4 uRing[${MAX_RINGS}];        // spin offset, gather, charge, -
uniform vec4 uRipples[${MAX_RIPPLES}];   // start (clock), strength, -, -
uniform vec2 uResolution;
uniform vec2 uCenter;
uniform float uScale;
uniform float uTwist;
uniform vec2 uMouse;                     // lagged pointer, design space
uniform float uMouseInfluence;           // 0..1, eased in/out
uniform float uMouseRadius;
uniform float uLight;                    // dive hole radius, CSS px (0 = closed)
uniform float uAlpha;

out vec2 vUv;
out float vAlpha;
out float vCentre;

const float PI = 3.14159265;
const float DOT_INDEX = ${f(DOT_GLYPH)};
const float DOT_SIZE_PX = ${f(4 * DESIGN_PX)};
const float LIGHT_CRUMBLE = 0.45;        // dot band outside the hole, × radius
const float LIGHT_FADE = 0.10;           // fade band outside the hole, × radius

float hash(float n) { return fract(sin(n) * 43758.5453123); }

void main() {
  vec4 ring = uRing[int(aShape.w)];
  float glyph = aGlyph.x;
  float size = aGlyph.y;
  float seed = aGlyph.z;
  float kind = aGlyph.w;
  bool isCentre = kind > 1.5;
  bool isLetter = kind < 0.5;

  float radius = aShape.x * (1.0 - 0.12 * ring.y);
  float theta = aShape.y + uTime * aShape.z + ring.x + uTwist;
  float grow = 1.0;

  for (int k = 0; k < ${MAX_RIPPLES}; k++) {
    vec4 rp = uRipples[k];
    if (rp.y <= 0.0) continue;
    float age = uClock - rp.x;
    if (age < 0.0 || age > ${f(RIPPLE.duration)}) continue;
    float life = age / ${f(RIPPLE.duration)};
    float front = ${f(RIPPLE.reach)} * (1.0 - (1.0 - life) * (1.0 - life));
    float band = 1.0 - smoothstep(0.0, ${f(RIPPLE.band / 2)}, abs(aShape.x - front));
    float amount = band * (1.0 - life) * rp.y;
    radius += ${f(RIPPLE.push)} * amount;
    grow += ${f(RIPPLE.grow)} * amount;
  }

  vec2 ringCenter = isCentre ? vec2(0.0) : vec2(cos(theta), sin(theta)) * radius;
  vec2 pos = ringCenter;

  // Hover: a soft circle around the pointer. 2.5x saturates the middle so it
  // fully clears; the per-glyph random cutoff below makes the edge ragged.
  float mouseDist = length(ringCenter - uMouse);
  float hover = (1.0 - smoothstep(0.0, uMouseRadius, mouseDist)) * uMouseInfluence;

  // Charge: some letters shake, some flicker to dots.
  float charge = ring.z;
  float tick30 = floor(uClock * 30.0);
  if (isLetter && hash(seed * 7.13) < 0.18) {
    pos += (vec2(hash(seed + tick30), hash(seed * 3.1 + tick30)) - 0.5) * 0.004 * charge;
  }
  float crumble = isLetter && hash(seed * 1.7 + floor(uClock * 9.0)) < 0.15 * charge ? 1.0 : 0.0;

  vec2 px = uCenter + vec2(pos.x, -pos.y) * uScale;

  // Dive: letters in a band just outside the hole crumble to dots, and fade
  // out right at its edge. The hole itself is cut by the second pass (hole*).
  float lightReach = 0.0;
  float lightFade = 1.0;
  if (uLight > 0.0) {
    float d = distance(px, uCenter);
    lightReach = 1.0 - smoothstep(uLight, uLight * (1.0 + LIGHT_CRUMBLE) + 1e-5, d);
    lightFade = smoothstep(uLight, uLight * (1.0 + LIGHT_FADE) + 1e-5, d);
  }

  // Letters swap to the dot glyph: hover, charge flicker and the dive hole all
  // feed one strength, compared against a stable per-glyph cutoff.
  float strength = max(max(hover * 2.5, crumble), lightReach);
  float dotSeed = aShape.y * 7.13 + aShape.x * 13.97;
  float threshold = fract(sin(dotSeed * 12.9898) * 43758.5453);
  float isDot = isLetter ? step(threshold, strength) : 0.0;
  glyph = mix(glyph, DOT_INDEX, isDot);
  size = mix(size, DOT_SIZE_PX, isDot);

  float side = size * grow * ${f(ATLAS.cell / ATLAS.fontPx)} * uScale;
  float rot = theta + PI * 0.5;
  vec2 local = position * side;
  vec2 turned = vec2(
    cos(rot) * local.x - sin(rot) * local.y,
    sin(rot) * local.x + cos(rot) * local.y
  );
  px += vec2(turned.x, -turned.y);

  vec2 clip = px / uResolution * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);

  float col = mod(glyph, ${f(ATLAS.cols)});
  float row = floor(glyph / ${f(ATLAS.cols)});
  vUv = vec2(
    (col + position.x + 0.5) / ${f(ATLAS.cols)},
    1.0 - (row + 0.5 - position.y) / ${f(ATLAS.rows)}
  );

  float dim = mix(0.85, 1.0, smoothstep(0.0, 0.85, radius));
  vAlpha = uAlpha * (isCentre ? 1.0 : dim) * lightFade;
  vCentre = isCentre ? 1.0 : 0.0;
}
`

export const fragment = /* glsl */ `#version 300 es
precision mediump float;

uniform sampler2D tAtlas;
uniform vec3 uInk;
uniform vec3 uCentreColour;

in vec2 vUv;
in float vAlpha;
in float vCentre;
out vec4 outColor;

void main() {
  float a = texture(tAtlas, vUv).a * vAlpha;
  if (a < 0.002) discard;
  vec3 colour = mix(uInk, uCentreColour, vCentre);
  outColor = vec4(colour * a, a);
}
`

/**
 * Dive hole: one quad over the circle at `uCenter`. Drawn after the glyphs
 * with blend (ONE, ONE_MINUS_SRC_ALPHA, ZERO, ONE_MINUS_SRC_ALPHA), so the
 * black source scales the premultiplied destination (colour and alpha) by
 * 1 − coverage: the canvas turns transparent inside the circle and whatever is
 * laid out behind the stage shows through.
 */
export const holeVertex = /* glsl */ `#version 300 es
precision highp float;

in vec2 position;

uniform vec2 uResolution;
uniform vec2 uCenter;
uniform float uRadius;

out vec2 vOffset;

void main() {
  // 2px of slack around the circle for the anti-aliased edge.
  vOffset = position * 2.0 * (uRadius + 2.0);
  vec2 clip = (uCenter + vOffset) / uResolution * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`

export const holeFragment = /* glsl */ `#version 300 es
precision highp float;

uniform float uRadius;

in vec2 vOffset;
out vec4 outColor;

void main() {
  float d = length(vOffset);
  float edge = fwidth(d);
  float coverage = 1.0 - smoothstep(uRadius - edge, uRadius, d);
  if (coverage < 0.002) discard;
  outColor = vec4(0.0, 0.0, 0.0, coverage);
}
`
