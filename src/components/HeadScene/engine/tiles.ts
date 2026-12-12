import {
  BoxGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  type IUniform,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  RGBADepthPacking,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
} from 'three'

import type { HeadLayout } from './layout'

/**
 * The head's tiles: one instanced box, drawn once. Every tile's motion (the
 * entrance, the turn of the head and neck, the lift under the pointer, the
 * dive) happens in the vertex shader, so the CPU only updates a few uniforms
 * per frame. The same vertex code is injected into the depth material, so
 * shadows follow the motion.
 */

/** Point the head and neck turn about (the base of the skull). */
export const HEAD_PIVOT = new Vector3(0, -1.15, -0.2)

export interface TileUniforms {
  [uniform: string]: IUniform
  uTime: IUniform<number>
  /** 0 → 1 entrance: tiles swirl in and settle. */
  uAssemble: IUniform<number>
  /** Press-and-hold: tiles drift off the surface. */
  uExplode: IUniform<number>
  /** Scroll dive: tiles part around the camera's path. */
  uTunnel: IUniform<number>
  /** Uniform scale, used to clear the tiles away at the end of the dive. */
  uShrink: IUniform<number>
  /** Yaw, pitch, roll of the head in radians. */
  uHeadRot: IUniform<Vector3>
  /** Angular velocity (yaw, pitch); loose tiles trail behind the turn. */
  uHeadVel: IUniform<Vector2>
  /** Pointer in NDC, and how strongly it acts (0–1). */
  uPointer: IUniform<Vector3>
  /** Click ripple: origin in NDC, age in seconds, strength. */
  uRipple: IUniform<Vector4>
  /** The main camera, needed in the shadow pass too. */
  uViewProj: IUniform<Matrix4>
  uCamPos: IUniform<Vector3>
  /** Aspect ratio of the canvas, x over y. */
  uAspect: IUniform<number>
}

export function createTileUniforms(): TileUniforms {
  return {
    uTime: { value: 0 },
    uAssemble: { value: 0 },
    uExplode: { value: 0 },
    uTunnel: { value: 0 },
    uShrink: { value: 1 },
    uHeadRot: { value: new Vector3() },
    uHeadVel: { value: new Vector2() },
    uPointer: { value: new Vector3() },
    uRipple: { value: new Vector4(0, 0, 100, 0) },
    uViewProj: { value: new Matrix4() },
    uCamPos: { value: new Vector3() },
    uAspect: { value: 1 },
  }
}

/** Turning the head: yaw about Y, pitch about X, roll about Z, about the skull base. */
export const BEND_GLSL = /* glsl */ `
uniform vec3 uHeadRot;
uniform vec2 uHeadVel;

const vec3 HEAD_PIVOT = vec3(${HEAD_PIVOT.x}, ${HEAD_PIVOT.y}, ${HEAD_PIVOT.z});

// How much of the turn a point at rest height y takes: the shoulders stay put.
float neckWeight(float y) {
  return smoothstep(-2.3, -1.0, y);
}

vec3 bendVec(vec3 v, vec3 rot) {
  float c = cos(rot.z), s = sin(rot.z);
  v = vec3(c * v.x - s * v.y, s * v.x + c * v.y, v.z);
  c = cos(rot.y); s = sin(rot.y);
  v = vec3(v.x, c * v.y - s * v.z, s * v.y + c * v.z);
  c = cos(rot.x); s = sin(rot.x);
  return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}

vec3 bendPoint(vec3 p, vec3 rot) {
  return HEAD_PIVOT + bendVec(p - HEAD_PIVOT, rot);
}
`

const TILE_VERTEX_PARS = /* glsl */ `
attribute vec3 aCenter;
attribute vec4 aQuat;
attribute vec3 aSize;
attribute vec4 aUv;
attribute vec4 aParams;
attribute vec3 aTint;

uniform float uTime;
uniform float uAssemble;
uniform float uExplode;
uniform float uTunnel;
uniform float uShrink;
uniform vec3 uPointer;
uniform vec4 uRipple;
uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uAspect;

${BEND_GLSL}

vec3 qrot(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}
vec4 qmul(vec4 a, vec4 b) {
  return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz));
}
vec4 qaxis(vec3 axis, float angle) {
  return vec4(axis * sin(angle * 0.5), cos(angle * 0.5));
}
vec3 hash3(float n) {
  return fract(sin(vec3(n, n + 17.13, n + 41.71)) * vec3(43758.5453, 22578.1459, 19642.3490));
}

// Resolves a tile's animated transform. Returns xyz = centre, w = scale;
// the orientation, turn of the head and pointer lift come back by reference.
vec4 tileState(out vec4 q, out vec3 rot, out float lift) {
  float seed = aParams.x;
  float loose = aParams.y;
  vec3 h = hash3(seed * 91.7 + 0.37);
  vec3 c = aCenter;
  q = aQuat;
  float size = 1.0;
  vec3 n = qrot(q, vec3(0.0, 0.0, 1.0));

  // Entrance: bottom to top, each tile spiralling in from behind the head.
  float order = clamp((c.y + 2.8) / 4.1, 0.0, 1.0);
  float delay = mix(order, h.x, 0.4) * 0.6;
  float arrive = clamp((uAssemble - delay) / 0.4, 0.0, 1.0);
  float settle = 1.0 - pow(1.0 - arrive, 4.0);
  float away = 1.0 - settle;
  vec3 outward = normalize(c - vec3(0.0, -0.4, -0.1) + (h - 0.5) * 0.9);
  vec3 from = c + outward * (1.6 + 3.2 * h.y) + vec3(0.0, 0.5, -4.5);
  c = mix(c, from, away);
  float swirl = away * away * (2.4 + h.z);
  c.xz = mat2(cos(swirl), -sin(swirl), sin(swirl), cos(swirl)) * (c.xz - vec2(0.0, -0.1)) + vec2(0.0, -0.1);
  q = qmul(qaxis(normalize(h - 0.5), away * 5.0), q);
  size *= smoothstep(0.0, 0.3, arrive);

  // Press and hold: everything loosens and drifts off the surface.
  vec3 radial = normalize(c - vec3(0.0, clamp(c.y, -1.7, 0.4), -0.1));
  c += normalize(n + radial) * uExplode * (0.12 + 0.75 * h.y * h.y) * (1.0 + loose);
  q = qmul(qaxis(normalize(h.zxy - 0.5), uExplode * (h.x - 0.5) * 1.8), q);

  // Dive: tiles part around the view axis and tumble past the camera.
  vec2 aside = normalize(c.xy - vec2(0.0, -0.25) + (h.xy - 0.5) * 0.5);
  c.xy += aside * uTunnel * (0.9 + 2.6 * h.z);
  c.z += uTunnel * (h.x - 0.35) * 2.4;
  q = qmul(qaxis(normalize(h.yzx - 0.5), uTunnel * (h.y - 0.5) * 3.5), q);

  // Idle: loose tiles breathe along their normals.
  c += n * sin(uTime * (0.5 + h.x) + seed * 50.0) * 0.006 * (0.3 + 5.0 * loose);

  // Loose tiles trail the head's turn a little.
  rot = (uHeadRot - vec3(uHeadVel * 0.14 * loose, 0.0)) * neckWeight(aCenter.y);

  // Pointer: tiles facing the camera lift towards it, and a click sends a ring out.
  vec3 world = bendPoint(c, rot);
  vec3 facingN = bendVec(n, rot);
  vec4 clip = uViewProj * vec4(world, 1.0);
  vec2 ndc = clip.xy / max(clip.w, 0.001);
  float facing = smoothstep(0.0, 0.45, dot(facingN, normalize(uCamPos - world)));
  vec2 toPointer = (ndc - uPointer.xy) * vec2(uAspect, 1.0);
  float hover = exp(-dot(toPointer, toPointer) / 0.012) * uPointer.z * facing;
  float ringAt = length((ndc - uRipple.xy) * vec2(uAspect, 1.0)) - uRipple.z * 1.5;
  float ring = exp(-ringAt * ringAt / 0.006) * uRipple.w * exp(-uRipple.z * 2.2) * facing;
  lift = hover + ring;
  c += n * (hover * (0.035 + 0.09 * h.y) + ring * (0.05 + 0.1 * h.z));
  size *= 1.0 + 0.05 * hover;

  return vec4(c, size * uShrink);
}
`

const TILE_VERTEX_BEGIN = /* glsl */ `
vec4 tileQ;
vec3 tileRot;
float tileLift;
vec4 tile = tileState(tileQ, tileRot, tileLift);
vec3 transformed = bendPoint(tile.xyz + qrot(tileQ, position * aSize * tile.w), tileRot);
`

const TILE_VARYINGS = /* glsl */ `
varying vec2 vTileUv;
// x = 1 on the tile's front face; yz = position across that face, 0–1.
varying vec3 vTileFace;
varying vec2 vTileSize;
varying vec3 vTileTint;
// x = kind (0 plate, 1 paper, 2 screen), y = pointer lift, z = seed.
varying vec3 vTileLook;
varying vec3 vTileX;
varying vec3 vTileY;
`

export interface Tiles {
  /** Draws nothing until `place` is called; its shaders can be compiled before then. */
  readonly mesh: Mesh
  readonly uniforms: TileUniforms
  /** Puts the tiles where the layout says. */
  place(layout: HeadLayout): void
  dispose(): void
}

export function createTiles(atlas: Texture, uniforms: TileUniforms): Tiles {
  const box = new BoxGeometry(1, 1, 1)
  const geometry = new InstancedBufferGeometry()
  geometry.index = box.index
  geometry.setAttribute('position', box.getAttribute('position'))
  geometry.setAttribute('normal', box.getAttribute('normal'))
  geometry.setAttribute('uv', box.getAttribute('uv'))
  geometry.instanceCount = 0

  const material = new MeshStandardMaterial({ map: atlas })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        ${TILE_VERTEX_PARS}
        ${TILE_VARYINGS}`,
      )
      // Position first: the normal needs the tile's resolved orientation.
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `${TILE_VERTEX_BEGIN}
        vec3 objectNormal = bendVec(qrot(tileQ, normal), tileRot);
        vTileUv = aUv.xy + uv * aUv.zw;
        vTileFace = vec3(step(0.5, normal.z), uv);
        vTileSize = aSize.xy * tile.w;
        vTileTint = aTint;
        vTileLook = vec3(aParams.z, tileLift, aParams.x);
        vTileX = normalMatrix * bendVec(qrot(tileQ, vec3(1.0, 0.0, 0.0)), tileRot);
        vTileY = normalMatrix * bendVec(qrot(tileQ, vec3(0.0, 1.0, 0.0)), tileRot);`,
      )
      .replace('#include <begin_vertex>', '')

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${TILE_VARYINGS}`)
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        float tileKind = vTileLook.x;
        float tilePaper = 1.0 - step(0.5, abs(tileKind - 1.0));
        float tileScreen = step(1.5, tileKind);
        float tilePlate = 1.0 - step(0.5, tileKind);
        float tileFront = step(0.5, vTileFace.x);
        vec3 tileTexel = texture2D(map, vTileUv).rgb;
        float tileLuma = dot(tileTexel, vec3(0.299, 0.587, 0.114));
        // Edges: paper shows its stock, screens and plates a dark machined rim.
        vec3 tileRim = mix(vec3(0.05), vec3(0.62, 0.6, 0.56), tilePaper);
        vec3 tileSurface = mix(tileRim, tileTexel, tileFront) * vTileTint;
        diffuseColor.rgb *= tileSurface;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        float tilePrint = tilePlate * tileFront * smoothstep(0.5, 0.8, tileLuma);
        float roughnessFactor = tilePaper * 0.9
          + tileScreen * mix(0.5, 0.16, tileFront)
          + tilePlate * mix(0.46, 0.68, fract(vTileLook.z * 7.31));
        // Print on a plate is paint, not metal.
        roughnessFactor = mix(roughnessFactor, 0.8, tilePrint);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        /* glsl */ `
        float metalnessFactor = tilePlate * mix(0.9, 0.2, tilePrint);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        // Screens are lit from within; everything glows a touch under the pointer.
        float tileGlow = tileScreen * tileFront * smoothstep(0.16, 0.75, tileLuma);
        totalEmissiveRadiance += tileTexel * tileGlow * (0.85 + 1.6 * vTileLook.y);
        totalEmissiveRadiance += tileSurface * vTileLook.y * 0.35 * tileFront;`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        /* glsl */ `#include <normal_fragment_begin>
        if (vTileFace.x > 0.5) {
          // A chamfer along each tile's edge, so the rims catch the light.
          vec2 tileLocal = vTileFace.yz - 0.5;
          vec2 tileEdge = 1.0 - smoothstep(0.0, 0.007, (0.5 - abs(tileLocal)) * vTileSize);
          vec2 tilePush = sign(tileLocal) * tileEdge;
          normal = normalize(
            normal + (normalize(vTileX) * tilePush.x + normalize(vTileY) * tilePush.y) * 0.9
          );
        }`,
      )
  }
  material.customProgramCacheKey = () => 'head-tiles'

  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking })
  depth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${TILE_VERTEX_PARS}`)
      .replace('#include <begin_vertex>', TILE_VERTEX_BEGIN)
  }
  depth.customProgramCacheKey = () => 'head-tiles-depth'

  const mesh = new Mesh(geometry, material)
  mesh.customDepthMaterial = depth
  mesh.castShadow = true
  mesh.receiveShadow = true
  // Instances move far from the unit box's bounds; never cull.
  mesh.frustumCulled = false

  return {
    mesh,
    uniforms,
    place(layout) {
      geometry.setAttribute('aCenter', new InstancedBufferAttribute(layout.center, 3))
      geometry.setAttribute('aQuat', new InstancedBufferAttribute(layout.quat, 4))
      geometry.setAttribute('aSize', new InstancedBufferAttribute(layout.size, 3))
      geometry.setAttribute('aUv', new InstancedBufferAttribute(layout.uv, 4))
      geometry.setAttribute('aParams', new InstancedBufferAttribute(layout.params, 4))
      geometry.setAttribute('aTint', new InstancedBufferAttribute(layout.tint, 3))
      geometry.instanceCount = layout.count
    },
    dispose() {
      geometry.dispose()
      box.dispose()
      material.dispose()
      depth.dispose()
    },
  }
}
