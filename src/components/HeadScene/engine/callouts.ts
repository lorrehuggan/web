import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  type Color,
  type IUniform,
  LinearFilter,
  LineSegments,
  Mesh,
  Points,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  type Vector2,
  type Vector3,
} from 'three'

import { castToSurface, headNormal } from './headField'
import { add, scale, type Vec3 } from './math'
import { BEND_GLSL } from './tiles'

/**
 * Drafting callouts: hairlines from points on the head out to small mono
 * labels, like the annotations on an exploded technical drawing. They are
 * attached to the head, so they swing with it; the labels stay facing the camera.
 *
 * They are drawn over the picture after the depth of field, so the lens never
 * blurs them. The depth buffer is not theirs by then, so each fragment tests
 * itself against the scene's depth (`tDepth`) to stay hidden behind the head.
 */

export interface CalloutUniforms {
  [uniform: string]: IUniform
  uHeadRot: IUniform<Vector3>
  uHeadVel: IUniform<Vector2>
  uAlpha: IUniform<number>
  uPixelRatio: IUniform<number>
  /** The scene's depth buffer, and its size in pixels. */
  tDepth: IUniform<Texture | null>
  uResolution: IUniform<Vector2>
}

export interface Callouts {
  readonly objects: readonly (LineSegments | Points | Mesh)[]
  dispose(): void
}

/** Where each callout touches the head: angle around it (0 = nose, + = its left) and height. */
const ANCHORS: readonly { theta: number; y: number }[] = [
  { theta: 0.95, y: 0.82 },
  { theta: -0.85, y: 0.62 },
  { theta: 1.25, y: 0.12 },
  { theta: -1.15, y: -0.02 },
  { theta: 0.75, y: -0.58 },
  { theta: -0.8, y: -0.74 },
  { theta: 1.1, y: -1.4 },
  { theta: -1.2, y: -1.66 },
]

const LABEL_HEIGHT = 0.085
const ROW = 44
const ATLAS_WIDTH = 512

/** Discards the fragment if the scene is in front of it. */
const OCCLUDE_GLSL = /* glsl */ `
uniform highp sampler2D tDepth;
uniform vec2 uResolution;
void occlude() {
  if (gl_FragCoord.z > texture2D(tDepth, gl_FragCoord.xy / uResolution).r + 1e-5) discard;
}
`

const lineVertex = /* glsl */ `
${BEND_GLSL}
uniform float uPixelRatio;
void main() {
  vec3 rot = uHeadRot * neckWeight(position.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(bendPoint(position, rot), 1.0);
  gl_PointSize = 3.5 * uPixelRatio;
}
`
const lineFragment = /* glsl */ `
${OCCLUDE_GLSL}
uniform vec3 uColour;
uniform float uAlpha;
void main() {
  occlude();
  gl_FragColor = vec4(uColour, uAlpha);
}
`

const labelVertex = /* glsl */ `
${BEND_GLSL}
attribute vec3 aAnchor;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 rot = uHeadRot * neckWeight(aAnchor.y);
  vec4 view = viewMatrix * vec4(bendPoint(aAnchor, rot), 1.0);
  // "position" holds the corner's offset from the anchor: a billboard in view space.
  view.xy += position.xy;
  gl_Position = projectionMatrix * view;
}
`
const labelFragment = /* glsl */ `
${OCCLUDE_GLSL}
uniform sampler2D tLabels;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  occlude();
  vec4 texel = texture2D(tLabels, vUv);
  gl_FragColor = vec4(texel.rgb, texel.a * uAlpha);
}
`

export function createCallouts(
  labels: readonly string[],
  style: { mono: string; text: string; accent: string; halo: string; line: Color },
  uniforms: CalloutUniforms,
): Callouts {
  const count = Math.min(labels.length, ANCHORS.length)
  const canvas = document.createElement('canvas')
  canvas.width = ATLAS_WIDTH
  canvas.height = ROW * Math.max(1, count)
  const ctx = canvas.getContext('2d')

  const linePositions: number[] = []
  const dotPositions: number[] = []
  const anchors: number[] = []
  const corners: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  for (let i = 0; i < count; i++) {
    const anchor = ANCHORS[i]
    const text = labels[i]
    if (!anchor || text === undefined) continue
    const direction: Vec3 = [Math.sin(anchor.theta), 0, Math.cos(anchor.theta)]
    const axis: Vec3 = [0, anchor.y, -0.1]
    const surface = castToSurface(add(axis, scale(direction, 3)), scale(direction, -1), 3)
    if (!surface) continue
    const side = Math.sign(anchor.theta) || 1
    const from = add(surface, scale(headNormal(surface), 0.12))
    // Out and slightly up to an elbow, then level to the label.
    const elbow: Vec3 = [side * 1.02, from[1] + 0.12, from[2] * 0.75]
    const end: Vec3 = [side * 1.14, elbow[1], elbow[2]]
    linePositions.push(...from, ...elbow, ...elbow, ...end)
    dotPositions.push(...from)

    // Label: an accent index, then the text.
    let width = 0
    if (ctx) {
      const y = i * ROW + ROW / 2
      ctx.textBaseline = 'middle'
      ctx.font = `500 22px ${style.mono}`
      const index = String(i + 1).padStart(2, '0')
      const upper = text.toUpperCase()
      const indexWidth = ctx.measureText(`${index}  `).width
      width = Math.min(ATLAS_WIDTH - 8, indexWidth + ctx.measureText(upper).width + 4)
      // A dark halo keeps the label legible where it crosses the disc.
      ctx.lineJoin = 'round'
      ctx.lineWidth = 4
      ctx.strokeStyle = style.halo
      ctx.strokeText(index, 4, y)
      ctx.strokeText(upper, 4 + indexWidth, y)
      ctx.fillStyle = style.accent
      ctx.fillText(index, 4, y)
      ctx.fillStyle = style.text
      ctx.fillText(upper, 4 + indexWidth, y)
    }
    const worldWidth = ((width + 4) / ROW) * LABEL_HEIGHT
    const near = side * 0.05
    const far = near + side * worldWidth
    const left = Math.min(near, far)
    const right = Math.max(near, far)
    const base = anchors.length / 3
    for (const [x, y, u, v] of [
      [left, -LABEL_HEIGHT / 2, 0, 1 - (i + 1) / count],
      [right, -LABEL_HEIGHT / 2, (width + 4) / ATLAS_WIDTH, 1 - (i + 1) / count],
      [right, LABEL_HEIGHT / 2, (width + 4) / ATLAS_WIDTH, 1 - i / count],
      [left, LABEL_HEIGHT / 2, 0, 1 - i / count],
    ] as const) {
      anchors.push(...end)
      corners.push(x, y, 0)
      uvs.push(u, v)
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.minFilter = LinearFilter
  texture.generateMipmaps = false

  const lineUniforms = { ...uniforms, uColour: { value: style.line } }
  const lineMaterial = new ShaderMaterial({
    vertexShader: lineVertex,
    fragmentShader: lineFragment,
    uniforms: lineUniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  })
  const lineGeometry = new BufferGeometry()
  lineGeometry.setAttribute('position', new BufferAttribute(new Float32Array(linePositions), 3))
  const lines = new LineSegments(lineGeometry, lineMaterial)

  const dotGeometry = new BufferGeometry()
  dotGeometry.setAttribute('position', new BufferAttribute(new Float32Array(dotPositions), 3))
  const dots = new Points(dotGeometry, lineMaterial)

  const labelMaterial = new ShaderMaterial({
    vertexShader: labelVertex,
    fragmentShader: labelFragment,
    uniforms: { ...uniforms, tLabels: { value: texture } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  })
  const labelGeometry = new BufferGeometry()
  labelGeometry.setAttribute('position', new BufferAttribute(new Float32Array(corners), 3))
  labelGeometry.setAttribute('aAnchor', new BufferAttribute(new Float32Array(anchors), 3))
  labelGeometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  labelGeometry.setIndex(indices)
  const labelMesh = new Mesh(labelGeometry, labelMaterial)

  const objects = [lines, dots, labelMesh]
  for (const object of objects) object.frustumCulled = false

  return {
    objects,
    dispose() {
      lineGeometry.dispose()
      dotGeometry.dispose()
      labelGeometry.dispose()
      lineMaterial.dispose()
      labelMaterial.dispose()
      texture.dispose()
    },
  }
}
