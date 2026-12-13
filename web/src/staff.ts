import { centre } from './forecast'
import type { Zone } from './gen/hackstage/v1/site_pb'
import type { XY } from './map'

export const WALK_MPS = 1.3
// The demo plays walks four times faster. Labels still show the real walking time.
export const SPEEDUP = 4
const NAMES = ['Ana', 'Mihai', 'Ioana', 'Radu', 'Elena', 'Vlad', 'Sara', 'Dan']
// Zone centres hold the gateway icon, so staff stand a few metres off it.
const OFFSET_M = 6

export type Staff = {
  id: number
  name: string
  from: XY
  to: XY
  start: number
  ms: number
  zone?: bigint
}
export type StaffState = 'idle' | 'en route' | 'on site'

// initialStaff puts idle staff on the walkways, halfway between neighbouring zones.
export function initialStaff(zones: Zone[]): Staff[] {
  const n = zones.length
  if (!n) return []
  return NAMES.map((name, id) => {
    const a = centre(zones[id % n]),
      b = centre(zones[(id + 1) % n])
    const p = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + Math.floor(id / n) * 4 }
    return { id, name, from: p, to: p, start: 0, ms: 0 }
  })
}

export function positionAt(s: Staff, now: number): XY {
  const t = s.ms ? Math.min(1, Math.max(0, (now - s.start) / s.ms)) : 1
  return { x: s.from.x + (s.to.x - s.from.x) * t, y: s.from.y + (s.to.y - s.from.y) * t }
}

export function stateOf(s: Staff, now: number): StaffState {
  if (s.zone === undefined) return 'idle'
  return now < s.start + s.ms ? 'en route' : 'on site'
}

export function distance(s: Staff) {
  return Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y)
}

export function walkSeconds(metres: number) {
  return Math.round(metres / WALK_MPS)
}

export function duration(seconds: number) {
  return seconds < 60 ? seconds + ' s' : Math.floor(seconds / 60) + ' min ' + (seconds % 60) + ' s'
}

export function nearestIdle(staff: Staff[], target: XY, now: number) {
  let best: Staff | undefined,
    bestM = Infinity
  for (const s of staff) {
    if (stateOf(s, now) !== 'idle') continue
    const p = positionAt(s, now)
    const m = Math.hypot(p.x - target.x, p.y - target.y)
    if (m < bestM) [best, bestM] = [s, m]
  }
  return best
}

// dispatch sends the nearest idle person to the zone. Each extra person stands a little further along.
export function dispatch(staff: Staff[], zone: Zone, now: number) {
  const c = centre(zone)
  const sent = staff.filter((s) => s.zone === zone.id).length
  const target = { x: c.x - OFFSET_M + sent * 4, y: c.y + OFFSET_M }
  const chosen = nearestIdle(staff, target, now)
  if (!chosen) return staff
  const from = positionAt(chosen, now)
  const ms = (Math.hypot(target.x - from.x, target.y - from.y) / WALK_MPS / SPEEDUP) * 1000
  return staff.map((s) =>
    s === chosen ? { ...s, from, to: target, start: now, ms, zone: zone.id } : s,
  )
}

export function resolve(staff: Staff[], id: number, now: number) {
  return staff.map((s) => {
    if (s.id !== id) return s
    const p = positionAt(s, now)
    return { ...s, from: p, to: p, start: now, ms: 0, zone: undefined }
  })
}
