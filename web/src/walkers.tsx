import { useEffect, useRef } from 'react'
import type { BraceletDot } from '@/gen/hackstage/v1/live_pb'

// The live feed sends one position a second. Easing each dot toward its latest position over about a second
// keeps it walking between frames instead of hopping and stopping.
const SMOOTH_S = 1.1
const OMEGA = 2 / SMOOTH_S

type Walker = { x: number; y: number; vx: number; vy: number; tx: number; ty: number }

/** step moves value toward target as a critically damped spring and returns the new value and velocity. */
function step(value: number, target: number, velocity: number, dt: number): [number, number] {
  const x = OMEGA * dt
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)
  const change = value - target
  const temp = (velocity + OMEGA * change) * dt
  return [target + (change + temp) * decay, (velocity - OMEGA * temp) * decay]
}

/** Walkers draws the live bracelets. Each dot glides continuously toward the position in the latest frame. */
export function Walkers({ dots, r }: { dots: BraceletDot[]; r: number }) {
  const circles = useRef(new Map<bigint, SVGCircleElement>())
  const walkers = useRef(new Map<bigint, Walker>())
  for (const d of dots) {
    const w = walkers.current.get(d.braceletId)
    if (w) {
      w.tx = d.xM
      w.ty = d.yM
    } else walkers.current.set(d.braceletId, { x: d.xM, y: d.yM, vx: 0, vy: 0, tx: d.xM, ty: d.yM })
  }
  useEffect(() => {
    const ids = new Set(dots.map((d) => d.braceletId))
    for (const id of walkers.current.keys()) if (!ids.has(id)) walkers.current.delete(id)
  }, [dots])
  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let last = performance.now()
    function tick(now: number) {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      for (const [id, w] of walkers.current) {
        if (still.matches) {
          w.x = w.tx
          w.y = w.ty
        } else {
          ;[w.x, w.vx] = step(w.x, w.tx, w.vx, dt)
          ;[w.y, w.vy] = step(w.y, w.ty, w.vy, dt)
        }
        const c = circles.current.get(id)
        if (!c) continue
        c.setAttribute('cx', w.x.toFixed(2))
        c.setAttribute('cy', w.y.toFixed(2))
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])
  return dots.map((d) => {
    const w = walkers.current.get(d.braceletId)!
    return (
      <circle
        key={d.braceletId}
        ref={(el) => {
          if (el) circles.current.set(d.braceletId, el)
          else circles.current.delete(d.braceletId)
        }}
        className="dot walker"
        cx={w.x}
        cy={w.y}
        r={r}
      />
    )
  })
}
