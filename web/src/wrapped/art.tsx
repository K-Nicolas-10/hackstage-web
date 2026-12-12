import { neon } from './recap'

export function Tri({ size = 14 }: { size?: number }) {
  return (
    <svg className="wTri" width={size} height={size * 0.86} viewBox="0 0 10 8.6" aria-hidden="true">
      <path d="M0 0h10L5 8.6z" fill={neon} />
    </svg>
  )
}

function ring(radius: number, phase: number) {
  const points: string[] = []
  for (let step = 0; step <= 72; step++) {
    const t = (step / 72) * Math.PI * 2
    const r = radius * (1 + 0.13 * Math.sin(3 * t + phase) + 0.06 * Math.sin(5 * t + phase * 2))
    points.push(`${(200 + r * Math.cos(t)).toFixed(1)},${(355 + r * Math.sin(t)).toFixed(1)}`)
  }
  return 'M' + points.join('L') + 'Z'
}
const rings = Array.from({ length: 11 }, (_, i) => ring(28 + i * 34, i * 0.55))

// Contours draws a topographic map that drifts behind every slide. Its centre moves per slide.
export function Contours({ shift }: { shift: number }) {
  const x = ((shift * 37) % 60) - 30
  const y = ((shift * 53) % 80) - 40
  return (
    <svg
      className="wContours"
      viewBox="0 0 400 711"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <g style={{ transform: `translate(${x}px, ${y}px)` }}>
        <g className="wSpin">
          {rings.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>
      </g>
    </svg>
  )
}
