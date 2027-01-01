import { OrthographicCamera, Scene, Vector3, WebGLRenderer } from 'three'
import type { ColorInfo, PartMesh } from '../../../shared/types'
import { loadMesh } from './meshCache'
import { disposeObject, lights, partObject } from './partObject'

const WIDTH = 220
const HEIGHT = 180

const images = new Map<string, Promise<string>>()
let renderer: WebGLRenderer | null = null
let queue: Promise<unknown> = Promise.resolve()

function render(mesh: PartMesh, color: ColorInfo): string {
  if (!renderer) {
    renderer = new WebGLRenderer({ antialias: true, alpha: true })
    renderer.setSize(WIDTH, HEIGHT)
  }
  const scene = new Scene()
  const object = partObject(mesh, color, false)
  scene.add(...lights(), object)

  const camera = new OrthographicCamera()
  camera.position.set(1, 0.85, 1.2).setLength(1000)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()

  // Fit the frustum tightly around the part as this camera sees it
  const toView = camera.matrixWorldInverse
  const point = new Vector3()
  let halfWidth = 0.1
  let halfHeight = 0.1
  for (let k = 0; k < mesh.positions.length; k += 3) {
    point.fromArray(mesh.positions, k).applyMatrix4(toView)
    halfWidth = Math.max(halfWidth, Math.abs(point.x))
    halfHeight = Math.max(halfHeight, Math.abs(point.y))
  }
  const scale = Math.max(halfWidth / WIDTH, halfHeight / HEIGHT) * 1.08
  camera.left = -scale * WIDTH
  camera.right = scale * WIDTH
  camera.top = scale * HEIGHT
  camera.bottom = -scale * HEIGHT
  camera.near = 1
  camera.far = 2000
  camera.updateProjectionMatrix()

  renderer.render(scene, camera)
  const image = renderer.domElement.toDataURL()
  disposeObject(object)
  return image
}

export const clearThumbnails = (): void => images.clear()

/** A rendered picture of a part, one at a time so the window stays responsive. */
export function thumbnail(ldrawId: string, color: ColorInfo): Promise<string> {
  const key = `${ldrawId}|${color.rgb}|${color.isTrans}`
  let image = images.get(key)
  if (!image) {
    image = loadMesh(ldrawId).then((mesh) => {
      const job = queue
        .then(() => new Promise((resolve) => setTimeout(resolve)))
        .then(() => render(mesh, color))
      queue = job.catch(() => undefined)
      return job
    })
    image.catch(() => images.delete(key))
    images.set(key, image)
  }
  return image
}
