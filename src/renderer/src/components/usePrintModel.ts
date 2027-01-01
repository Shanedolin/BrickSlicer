import { useCallback, useEffect, useState } from 'react'
import type { Fit } from '../../../shared/fit'
import type { PartMesh, PrintModel, TurnAxis } from '../../../shared/types'
import { errorText } from '../errorText'

/** The bed model is Z up, the viewer is Y up, and the viewer centres what it shows. */
function toViewer({ positions, size }: PrintModel): PartMesh {
  const out = new Float32Array(positions.length)
  for (let k = 0; k < positions.length; k += 3) {
    out[k] = positions[k]
    out[k + 1] = positions[k + 2] - size[2] / 2
    out[k + 2] = -positions[k + 1]
  }
  return { positions: out, zones: new Uint8Array(positions.length / 9), edges: new Float32Array(0), size }
}

/** The solid that would be exported, turned the way it will print. */
export function usePrintModel(
  ldrawId: string | undefined,
  wanted: boolean,
  fit: Fit,
  onTurned: () => void
) {
  const [loaded, setLoaded] = useState<{ id: string; mesh?: PartMesh; error?: string }>()
  const { grip, wallGap } = fit

  const load = useCallback(
    (id: string, turn?: TurnAxis) =>
      window.api
        .printModel(id, { grip, wallGap }, turn)
        .then((model) => setLoaded({ id, mesh: toViewer(model) }))
        .catch((error) => setLoaded({ id, error: errorText(error) })),
    [grip, wallGap]
  )

  useEffect(() => {
    if (wanted && ldrawId) void load(ldrawId)
  }, [ldrawId, wanted, load])

  return {
    model: wanted && loaded && loaded.id === ldrawId ? loaded : undefined,
    turn: (axis: TurnAxis) => {
      if (ldrawId) void load(ldrawId, axis).then(onTurned)
    }
  }
}
