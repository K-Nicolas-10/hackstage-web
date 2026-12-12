import { useEffect, useRef, useState } from 'react'
import type { GetWrappedResponse } from '@/gen/hackstage/v1/wrapped_pb'
import type { Energy } from './sample'

export function VideoAction({
  d,
  energy,
  poster,
}: {
  d: GetWrappedResponse
  energy?: Energy
  poster: Blob
}) {
  const [url, setUrl] = useState('')
  const [progress, setProgress] = useState<number>()
  const [error, setError] = useState(false)
  const task = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      task.current?.abort()
      if (url) URL.revokeObjectURL(url)
    },
    [url],
  )
  async function render() {
    const controller = new AbortController()
    task.current = controller
    setProgress(0)
    setError(false)
    try {
      const { encode } = await import('./video')
      const file = await encode(d, energy, poster, controller.signal, setProgress)
      if (!controller.signal.aborted) setUrl(URL.createObjectURL(file))
    } catch {
      if (!controller.signal.aborted) setError(true)
    } finally {
      if (task.current === controller) setProgress(undefined)
    }
  }
  return (
    <>
      {url && (
        <video
          src={url}
          muted
          playsInline
          autoPlay
          loop
          controls
          aria-label="Your 15 second recap"
        />
      )}
      <div className="videoAction">
        {url ? (
          <>
            <button className="wGhost" onClick={() => setUrl('')}>
              Poster
            </button>
            <a className="wPill" href={url} download="festival-wrapped.mp4">
              Save MP4 ↓
            </a>
          </>
        ) : progress !== undefined ? (
          <>
            <progress max="100" value={progress} aria-label="Encoding" />
            <span>{progress}%</span>
            <button className="wGhost" onClick={() => task.current?.abort()}>
              Cancel
            </button>
          </>
        ) : (
          <button className="wGhost" onClick={render}>
            {error ? 'Export failed · Retry' : 'Create video · 15s MP4'}
          </button>
        )}
      </div>
    </>
  )
}
