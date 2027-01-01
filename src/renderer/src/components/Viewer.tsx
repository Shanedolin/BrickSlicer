import { Canvas, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { GridHelper, PerspectiveCamera, Vector3 } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { ColorInfo, PartMesh } from '../../../shared/types'
import { disposeObject, lights, partObject } from '../three/partObject'

interface Props {
  mesh: PartMesh
  color: ColorInfo
  zones: boolean
  underside: boolean
  /** Draws the printer's bed under the part, in 8 mm squares */
  bed: boolean
}

function Scene({ mesh, color, zones, underside, bed }: Props) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const canvas = useThree((state) => state.gl.domElement)
  const invalidate = useThree((state) => state.invalidate)

  const object = useMemo(() => partObject(mesh, color, zones), [mesh, color, zones])
  const lamps = useMemo(lights, [])
  useEffect(() => () => disposeObject(object), [object])

  const grid = useMemo(() => {
    if (!bed) return null
    const squares = Math.ceil(Math.max(mesh.size[0], mesh.size[1]) / 8) + 2
    const lines = new GridHelper(squares * 8, squares, '#3ddc84', '#4a5560')
    lines.position.y = -mesh.size[2] / 2 - 0.02
    return lines
  }, [mesh, bed])

  useEffect(() => {
    const radius = new Vector3(...mesh.size).length() / 2
    const distance = (radius / Math.sin((camera.fov * Math.PI) / 360)) * 1.02
    camera.position.set(1, underside ? -0.9 : 0.85, 1.2).setLength(distance)
    camera.near = distance / 100
    camera.far = distance * 10
    camera.updateProjectionMatrix()

    const controls = new OrbitControls(camera, canvas)
    controls.addEventListener('change', () => invalidate())
    controls.update()
    invalidate()
    return () => controls.dispose()
  }, [mesh, underside, camera, canvas, invalidate])

  return (
    <>
      {lamps.map((lamp) => (
        <primitive key={lamp.uuid} object={lamp} />
      ))}
      <primitive object={object} />
      {grid && <primitive object={grid} />}
    </>
  )
}

/** Drag to turn, scroll to zoom. Redraws only when something changes. */
export function Viewer(props: Props) {
  return (
    <Canvas flat frameloop="demand" camera={{ fov: 30 }} dpr={[1, 2]}>
      <Scene {...props} />
    </Canvas>
  )
}
