import { useEffect, useState } from 'react'
import type { ColorInfo } from '../../../shared/types'
import { thumbnail } from '../three/thumbnails'
import { BrickIcon } from './BrickIcon'

export function Thumbnail({ ldrawId, color }: { ldrawId: string | undefined; color: ColorInfo }) {
  const [image, setImage] = useState<{ id: string; src: string }>()

  useEffect(() => {
    if (!ldrawId) return
    let current = true
    thumbnail(ldrawId, color)
      .then((src) => current && setImage({ id: `${ldrawId}|${color.rgb}`, src }))
      .catch((error) => console.warn(`No picture for ${ldrawId}`, error))
    return () => {
      current = false
    }
  }, [ldrawId, color])

  // A stand-in shows until the real picture for this part and color is ready
  return image && image.id === `${ldrawId}|${color.rgb}` ? (
    <img className="thumb" src={image.src} alt="" />
  ) : (
    <BrickIcon rgb={color.rgb} translucent={color.isTrans} />
  )
}
