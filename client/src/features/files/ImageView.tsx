import { useEffect, useRef, useState } from 'react'
import { useElementWidth } from './useElementWidth'

interface Props {
  blob: Blob
  name: string
  zoom: number
  onError: () => void
}

export default function ImageView({ blob, name, zoom, onError }: Props) {
  const image = useRef<HTMLImageElement>(null)
  const [natural, setNatural] = useState(0)
  const [ref, width] = useElementWidth()

  useEffect(() => {
    const url = URL.createObjectURL(blob)
    image.current!.src = url
    return () => URL.revokeObjectURL(url)
  }, [blob])

  return (
    <div className="viewer-body" ref={ref}>
      <img
        ref={image}
        className="viewer-page"
        alt={name}
        // Sin ampliar las pequeñas; el zoom parte de lo que se ve al abrir.
        style={natural ? { width: Math.min(natural, width) * zoom } : { maxWidth: '100%' }}
        onLoad={e => setNatural(e.currentTarget.naturalWidth)}
        onError={onError}
      />
    </div>
  )
}
