// Route files keep side-effect imports in the eager bundle. Importing the story styles here loads them with Wrapped only.
import './story.css'
import '@fontsource/anton'
import '@fontsource-variable/montserrat'
import { paintMascot } from './mascot'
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

export function Mascot({ name = 'The front-row loyalist' }: { name?: string }) {
  return (
    <canvas
      aria-hidden="true"
      className="wMascot"
      width="1200"
      height="1200"
      ref={(canvas) => {
        const ctx = canvas?.getContext('2d')
        if (!ctx) return
        ctx.setTransform(2, 0, 0, 2, 0, 0)
        ctx.clearRect(0, 0, 600, 600)
        paintMascot(ctx, name)
      }}
    />
  )
}

export function RecordArt() {
  return (
    <svg className="wRecord" aria-hidden="true" viewBox="-300 -300 600 600">
      <path
        fill="#ff704e"
        d="M-269 69L-201 -30L-293 -126L-148 -117L-176 -253L-49 -178L31 -294L77 -171L208 -240L172 -109L291 -92L198 11L280 127L142 119L167 264L47 186L-49 290L-84 177L-217 235L-166 109Z"
      />
      <g transform="rotate(-20)">
        <ellipse rx="293" ry="92" stroke="#fff9e9" strokeWidth="5" fill="none" />
        <circle r="206" fill="#111015" stroke="#fff9e9" strokeWidth="6" />
        {Array.from({ length: 13 }, (_, i) => (
          <circle
            key={i}
            r={100 + i * 8}
            stroke="#b89aff"
            strokeWidth="2"
            opacity=".66"
            fill="none"
          />
        ))}
        <path
          d="M-175 -96A200 200 0 0 1 -115 -164L115 164A200 200 0 0 1 175 96Z"
          fill="#fff9e9"
          opacity=".22"
        />
        <circle r="92" fill={neon} />
        <g className="wLabel">
          <ellipse cx="-24" cy="-25" rx="8" ry="22" fill="#111015" />
          <ellipse cx="24" cy="-25" rx="8" ry="22" fill="#111015" />
          <path
            d="M-54 15Q0 91 54 15"
            stroke="#111015"
            strokeWidth="10"
            strokeLinecap="round"
            fill="none"
          />
        </g>
        <circle r="8" fill="#111015" />
        <path d="M-293 0A293 92 0 0 0 293 0" fill="none" stroke="#fff9e9" strokeWidth="5" />
        <circle cx="-222" cy="60" r="20" fill="#b89aff" stroke="#111015" strokeWidth="5" />
      </g>
      {[
        'translate(-172 -143)',
        'translate(192 135) scale(.8)',
        'translate(200 -143) scale(.43)',
      ].map((t) => (
        <path
          key={t}
          transform={t}
          d="M0 -77L13 -13L77 0L13 13L0 77L-13 13L-77 0L-13 -13Z"
          fill="#fff9e9"
          stroke="#111015"
          strokeWidth="4"
        />
      ))}
    </svg>
  )
}
