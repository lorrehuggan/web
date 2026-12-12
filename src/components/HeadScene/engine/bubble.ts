import {
  Color,
  Group,
  HalfFloatType,
  IcosahedronGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  PerspectiveCamera,
  PointLight,
  type Scene,
  ShaderMaterial,
  Vector3,
  WebGLCubeRenderTarget,
  type WebGLRenderer,
} from 'three'

/**
 * What the head holds: a single bubble of liquid mirror, slowly changing
 * shape. It reflects the scene around it (the black hole, the tiles and the
 * hardware), so it is dark and glints through the seams while the head is
 * closed, and fills with the scene when a press pulls the tiles apart.
 *
 * The reflection is a cube map drawn from the bubble's centre every frame.
 * One liberty is taken with it. The hole is behind the bubble, where a mirror
 * shows it only as a sliver along its rim, so it is drawn a second time in
 * front, behind the tiles there, and through a longer lens (a convex mirror
 * makes everything far off tiny): that puts it in the middle of the bubble.
 */

/** Radius at rest, in world units. */
const RADIUS = 0.34
/** Edge of each face of the reflection, in pixels. */
const FACE_SIZE = 256
/** How far the surface moves in and out, as a fraction of the radius: at rest, and pulled open. */
const WOBBLE = 0.07
const WOBBLE_OPEN = 0.16

/**
 * The six views of a cube map, in face order (+X −X +Y −Y +Z −Z), set up as
 * three's own `CubeCamera` does for WebGL: read back with x mirrored.
 */
const FACES: readonly { readonly look: Vector3; readonly up: Vector3 }[] = [
  { look: new Vector3(1, 0, 0), up: new Vector3(0, 1, 0) },
  { look: new Vector3(-1, 0, 0), up: new Vector3(0, 1, 0) },
  { look: new Vector3(0, 1, 0), up: new Vector3(0, 0, -1) },
  { look: new Vector3(0, -1, 0), up: new Vector3(0, 0, 1) },
  { look: new Vector3(0, 0, 1), up: new Vector3(0, 1, 0) },
  { look: new Vector3(0, 0, -1), up: new Vector3(0, 1, 0) },
]
/** The faces that show the black hole: the one that looks at it (straight back), and the one opposite. */
const HOLE_VIEW = 5
const HOLE_COPY = 4
/** Which way the hole lies from the bubble. */
const HOLE_DIRECTION = new Vector3(0, 0, -1)
/** Field of view the copy of the hole is drawn with, in degrees: under 90 enlarges it. */
const HOLE_COPY_FOV = 56

const vertex = /* glsl */ `
uniform float uTime;
uniform float uWobble;

varying vec3 vWorld;
varying vec3 vNormal;

// Slow swells that fold into each other: 1 ± uWobble times the radius along dir.
float swell(vec3 p) {
  float t = uTime;
  float a = sin(p.x * 2.1 + t * 0.9 + 1.3 * sin(p.y * 1.7 - t * 0.6));
  float b = sin(p.y * 2.6 - t * 0.7 + 1.2 * sin(p.z * 2.2 + t * 0.5));
  float c = sin(p.z * 3.3 + t * 1.1 + sin(p.x * 2.9 - t * 0.4));
  return 0.5 * a + 0.3 * b + 0.2 * c;
}

vec3 surface(vec3 dir) {
  return dir * (1.0 + uWobble * swell(dir));
}

void main() {
  vec3 dir = normalize(position);
  float radius = length(position);
  // The normal of the moved surface, from two neighbouring points on it.
  vec3 side = normalize(cross(dir, abs(dir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 across = cross(dir, side);
  vec3 here = surface(dir);
  vec3 normal = normalize(cross(
    surface(normalize(dir + side * 0.02)) - here,
    surface(normalize(dir + across * 0.02)) - here
  ));
  vec4 world = modelMatrix * vec4(here * radius, 1.0);
  vWorld = world.xyz;
  vNormal = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const fragment = /* glsl */ `
uniform samplerCube tSurroundings;
uniform vec3 uGlow;
uniform float uTime;

varying vec3 vWorld;
varying vec3 vNormal;

void main() {
  vec3 normal = normalize(vNormal);
  vec3 view = normalize(cameraPosition - vWorld);
  float rim = pow(1.0 - max(dot(normal, view), 0.0), 5.0);
  vec3 bounce = reflect(-view, normal);
  // Drawn into a render target, the cube map is mirrored in x.
  vec3 seen = textureCube(tSurroundings, vec3(-bounce.x, bounce.yz)).rgb;

  // A mirror with a film on it: darker face on, clear and faintly coloured at grazing angles.
  vec3 film = 0.5 + 0.5 * cos(6.2831853 * (rim * 1.4 + uTime * 0.03 + vec3(0.0, 0.33, 0.67)));
  vec3 mirror = mix(vec3(0.84), mix(vec3(1.0), film, 0.2), rim);
  // Its own light: a thin lit edge, so it reads against the dark inside the head.
  gl_FragColor = vec4(seen * mirror + uGlow * (0.01 + 0.99 * rim), 1.0);
}
`

/** What the bubble reflects. */
export interface Surroundings {
  /** The lit scene around the bubble. */
  readonly scene: Scene
  /** Draws the black hole, as `camera` sees it, over the whole of the current render target. */
  drawHole(camera: PerspectiveCamera): void
}

export interface Bubble {
  /** Add to something that turns with the head, at the head's origin. */
  readonly object: Group
  /**
   * `open` 0–1: how far a press has pulled the tiles apart. `dive` 0–1: the
   * camera is on its way through, so the bubble clears out. `presence` 0–1: entrance.
   */
  update(time: number, open: number, dive: number, presence: number): void
  /** Redraws the reflection. Call once a frame, before the scene is drawn. */
  reflect(renderer: WebGLRenderer, surroundings: Surroundings): void
  dispose(): void
}

export function createBubble(accent: Color): Bubble {
  // Nearly white, with a breath of the accent: the bubble takes its colour from what it reflects.
  const glow = accent.clone().lerp(new Color(1, 0.97, 0.93), 0.8)
  const object = new Group()
  object.position.set(0, 0.1, -0.05)

  const surroundings = new WebGLCubeRenderTarget(FACE_SIZE, {
    type: HalfFloatType,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
  })
  const uniforms = {
    tSurroundings: { value: surroundings.texture },
    uGlow: { value: glow.clone() },
    uTime: { value: 0 },
    uWobble: { value: WOBBLE },
  }
  const geometry = new IcosahedronGeometry(RADIUS, 24)
  const material = new ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms })
  const mesh = new Mesh(geometry, material)
  // The surface moves outside the geometry's bounds.
  mesh.frustumCulled = false
  // It lights the inside of the head, and the tiles a press sends past it.
  const light = new PointLight(glow, 0, 4, 2)
  object.add(mesh, light)

  const eye = new PerspectiveCamera(90, 1, 0.08, 60)
  const holeEye = new PerspectiveCamera(HOLE_COPY_FOV, 1, 0.08, 60)
  holeEye.up.set(0, 1, 0)
  const centre = new Vector3()
  const target = new Vector3()

  return {
    object,
    update(time, open, dive, presence) {
      const clear = Math.max(0, 1 - dive * 2.2)
      // It arrives first, as a spark the tiles then close around.
      const spark = 1 - Math.min(1, Math.max(0, (presence - 0.25) / 0.6))
      const pulse = 0.85 + 0.15 * Math.sin(time * 1.7)
      uniforms.uTime.value = time
      uniforms.uWobble.value = WOBBLE + (WOBBLE_OPEN - WOBBLE) * open
      uniforms.uGlow.value
        .copy(glow)
        .multiplyScalar((0.22 + spark * spark * 3 + open * 0.1) * pulse)
      mesh.scale.setScalar(Math.max(0.0001, Math.min(1, presence * 9) * (1 + open * 0.7) * clear))
      light.intensity = presence * (0.3 + open * 5) * clear
    },
    reflect(renderer, around) {
      object.updateWorldMatrix(true, false)
      centre.setFromMatrixPosition(object.matrixWorld)
      eye.position.copy(centre)
      holeEye.position.copy(centre)
      holeEye.lookAt(target.copy(centre).add(HOLE_DIRECTION))
      holeEye.updateMatrixWorld()

      const target0 = renderer.getRenderTarget()
      const shadows = renderer.shadowMap.autoUpdate
      // The shadows from the frame before will do: no need to draw them six times over.
      renderer.shadowMap.autoUpdate = false
      mesh.visible = false
      // Mipmaps are made at the end of a draw: only the last one needs them.
      surroundings.texture.generateMipmaps = false
      FACES.forEach((face, index) => {
        eye.up.copy(face.up)
        eye.lookAt(target.copy(centre).add(face.look))
        eye.updateMatrixWorld()
        renderer.setRenderTarget(surroundings, index)
        renderer.clear()
        if (index === HOLE_VIEW) around.drawHole(eye)
        else if (index === HOLE_COPY) around.drawHole(holeEye)
        if (index === FACES.length - 1) surroundings.texture.generateMipmaps = true
        renderer.render(around.scene, eye)
      })
      mesh.visible = true
      renderer.shadowMap.autoUpdate = shadows
      renderer.setRenderTarget(target0)
    },
    dispose() {
      geometry.dispose()
      material.dispose()
      surroundings.dispose()
    },
  }
}
