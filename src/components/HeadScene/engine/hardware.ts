import {
  Color,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  Scene,
  TorusGeometry,
} from 'three'

import { HEAD_PIVOT } from './tiles'

/**
 * The parts of the head that are not tiles: a machined hub over each ear with
 * a lit ring, and a glowing core that shows through the seams and spills out
 * when the tiles are pulled apart.
 */

export interface Hardware {
  /** Add to the scene. Rotate it with the head: it pivots about the skull base. */
  readonly group: Group
  /**
   * `open` 0–1: how far a press has pulled the tiles apart. `dive` 0–1: the
   * camera is on its way through, so the hardware clears out. `presence` 0–1: entrance.
   */
  update(time: number, yaw: number, open: number, dive: number, presence: number): void
  dispose(): void
}

export function createHardware(accent: Color): Hardware {
  const group = new Group()
  group.position.copy(HEAD_PIVOT)
  // Children are placed in head space; this puts head space back under the pivot.
  const head = new Group()
  head.position.copy(HEAD_PIVOT).negate()
  group.add(head)

  const metal = new MeshStandardMaterial({ color: 0x3a3a40, metalness: 0.92, roughness: 0.34 })
  const dark = new MeshStandardMaterial({ color: 0x141416, metalness: 0.6, roughness: 0.5 })
  const lit = new MeshBasicMaterial({ color: accent.clone().multiplyScalar(1.7) })
  const housing = new CylinderGeometry(0.205, 0.225, 0.09, 56)
  const dial = new CylinderGeometry(0.15, 0.15, 0.05, 56)
  const knob = new CylinderGeometry(0.06, 0.07, 0.07, 32)
  const ring = new TorusGeometry(0.178, 0.006, 8, 96)
  const tick = new CylinderGeometry(0.008, 0.008, 0.055, 6)

  const dials: Group[] = []
  const hubs: Group[] = []
  for (const side of [-1, 1]) {
    const hub = new Group()
    hub.position.set(side * 0.83, -0.1, -0.05)
    // Cylinders stand along Y; lay them over so their axis points out of the ear.
    hub.rotation.z = (-side * Math.PI) / 2
    const base = new Mesh(housing, metal)
    const face = new Group()
    face.position.y = 0.06
    const plate = new Mesh(dial, dark)
    const centre = new Mesh(knob, metal)
    centre.position.y = 0.04
    const glow = new Mesh(ring, lit)
    glow.rotation.x = Math.PI / 2
    glow.position.y = 0.028
    face.add(plate, centre, glow)
    // Index marks around the dial.
    for (let i = 0; i < 12; i++) {
      const mark = new Mesh(tick, i % 3 === 0 ? lit : metal)
      const angle = (i / 12) * Math.PI * 2
      mark.position.set(Math.cos(angle) * 0.115, 0.028, Math.sin(angle) * 0.115)
      mark.rotation.z = Math.PI / 2
      mark.rotation.y = -angle
      face.add(mark)
    }
    hub.add(base, face)
    for (const mesh of [base, plate, centre]) {
      mesh.castShadow = true
      mesh.receiveShadow = true
    }
    head.add(hub)
    hubs.push(hub)
    dials.push(face)
  }

  const coreGeometry = new IcosahedronGeometry(0.34, 6)
  const coreMaterial = new MeshBasicMaterial({ color: accent })
  const core = new Mesh(coreGeometry, coreMaterial)
  core.position.set(0, 0.1, -0.05)
  const coreLight = new PointLight(accent, 0, 4, 2)
  coreLight.position.copy(core.position)
  head.add(core, coreLight)

  const coreColour = new Color()

  return {
    group,
    update(time, yaw, open, dive, presence) {
      const shown = Math.max(0, presence * 4 - 3)
      const scale =
        shown * shown * (3 - 2 * shown) * Math.max(0, 1 - open * 1.4) * Math.max(0, 1 - dive * 3)
      hubs.forEach((hub, i) => {
        hub.scale.setScalar(Math.max(0.0001, scale))
        hub.position.x = (i === 0 ? -1 : 1) * (0.83 + open * 0.5)
      })
      // The dials track the turn of the head, like a lens finding focus.
      dials.forEach((face, i) => {
        face.rotation.y = (i === 0 ? -1 : 1) * (yaw * 2.4 + time * 0.12)
      })
      // The core arrives first, as a spark the tiles then close around.
      const pulse = 0.85 + 0.15 * Math.sin(time * 1.7)
      const spark = 1 - Math.min(1, Math.max(0, (presence - 0.25) / 0.6))
      const energy = (0.35 + spark * spark * 2.2 + open * 2) * pulse
      coreMaterial.color.copy(coreColour.copy(accent).multiplyScalar(energy * 1.8))
      core.scale.setScalar(
        Math.max(
          0.0001,
          Math.min(1, presence * 9) * (1 + open * 0.35) * Math.max(0, 1 - dive * 2.2),
        ),
      )
      coreLight.intensity = presence * (0.3 + open * 9) * Math.max(0, 1 - dive * 2.2)
    },
    dispose() {
      for (const geometry of [housing, dial, knob, ring, tick, coreGeometry]) geometry.dispose()
      for (const material of [metal, dark, lit, coreMaterial]) material.dispose()
    },
  }
}

/**
 * The studio the head's metal reflects: soft boxes, a rim strip, and a warm
 * ring standing in for the accretion disc. Baked once into an environment map.
 */
export function createStudio(warm: Color, cool: Color) {
  const scene = new Scene()
  const disposables: { dispose(): void }[] = []
  const panel = (
    width: number,
    height: number,
    colour: Color,
    intensity: number,
    position: [number, number, number],
  ) => {
    const geometry = new PlaneGeometry(width, height)
    const material = new MeshBasicMaterial({ color: colour.clone().multiplyScalar(intensity) })
    const mesh = new Mesh(geometry, material)
    mesh.position.set(...position)
    mesh.lookAt(0, 0, 0)
    scene.add(mesh)
    disposables.push(geometry, material)
  }
  const white = new Color(1, 0.96, 0.9)
  // Key soft box: high, front left.
  panel(7, 5, white, 9, [-7, 6, 7])
  // Fill: wide and dim, front right.
  panel(8, 8, white, 0.9, [8, 1, 7])
  // Cool rim strip behind the right shoulder.
  panel(1.4, 10, cool, 1.8, [7.5, 1, -4])
  // Overhead strip.
  panel(9, 1.6, white, 4, [0, 9, 0])
  // Bounce from below.
  panel(14, 14, warm, 0.25, [0, -8, 0])
  // The disc, as the metal sees it.
  const torus = new TorusGeometry(5.2, 0.32, 12, 96)
  const torusMaterial = new MeshBasicMaterial({ color: warm.clone().multiplyScalar(7) })
  const discRing = new Mesh(torus, torusMaterial)
  discRing.position.set(0, 1, -9)
  scene.add(discRing)
  disposables.push(torus, torusMaterial)
  return {
    scene,
    dispose() {
      for (const item of disposables) item.dispose()
    },
  }
}
