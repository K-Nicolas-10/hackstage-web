import { useLayoutEffect, useRef } from 'react'
import type { BraceletDot, DensityCell } from './gen/hackstage/v1/live_pb'

const palette = [
  [40, 105, 255, 0],
  [39, 134, 255, 115],
  [26, 222, 228, 162],
  [175, 252, 89, 198],
  [255, 208, 64, 222],
  [255, 101, 55, 237],
  [255, 55, 106, 250],
]

export function Density({
  dots,
  w,
  h,
}: {
  dots: BraceletDot[] | DensityCell[]
  w: number
  h: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const scale = Math.min(3, 480 / Math.max(w, h))
  const width = Math.ceil(w * scale),
    height = Math.ceil(h * scale)
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const field = new Float32Array(width * height)
    const grouped = dots.length > 0 && 'count' in dots[0]
    const sigma = Math.max(1, (grouped ? 9 : 4) * scale)
    const radius = Math.ceil(3 * sigma)
    for (const dot of dots) {
      const cx = dot.xM * scale,
        cy = dot.yM * scale
      for (let y = Math.max(0, Math.floor(cy) - radius); y < Math.min(height, cy + radius); y++) {
        for (let x = Math.max(0, Math.floor(cx) - radius); x < Math.min(width, cx + radius); x++) {
          field[y * width + x] +=
            ('count' in dot ? dot.count / 5 : 1) *
            Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * sigma ** 2))
        }
      }
    }
    const image = ctx.createImageData(width, height)
    for (let i = 0; i < field.length; i++) {
      const v = Math.min(palette.length - 1, field[i])
      if (v < 0.03) continue
      const low = Math.min(Math.floor(v), palette.length - 2)
      for (let channel = 0; channel < 4; channel++) {
        image.data[4 * i + channel] =
          palette[low][channel] * (1 - v + low) + palette[low + 1][channel] * (v - low)
      }
    }
    ctx.putImageData(image, 0, 0)
  }, [dots, width, height, scale])
  return (
    <foreignObject width={w} height={h} pointerEvents="none">
      <canvas ref={ref} width={width} height={height} style={{ width: '100%', height: '100%' }} />
    </foreignObject>
  )
}
