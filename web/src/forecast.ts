import { timestampMs } from '@bufbuild/protobuf/wkt'
import type { ZoneFlow } from './gen/hackstage/v1/analytics_pb'
import type { Gateway, Zone } from './gen/hackstage/v1/site_pb'
import type { Performance } from './gen/hackstage/v1/wrapped_pb'

export const WAVE_AHEAD_MIN = 15

export type Route = { zone: Zone; people: number; after: number }
export type Wave = { set: Performance; stage: Zone; minutes: number; routes: Route[] }

// waves predicts where each stage crowd goes when its set ends within WAVE_AHEAD_MIN.
// It splits the current crowd by the recorded transitions out of that stage.
export function waves(
  sets: Performance[],
  zones: Zone[],
  flows: ZoneFlow[],
  count: (zone: bigint) => number,
  now: number,
): Wave[] {
  return sets.flatMap((set) => {
    const minutes = set.endsAt ? (timestampMs(set.endsAt) - now) / 60000 : -1
    const stage = zones.find((z) => z.id === set.zoneId)
    if (!stage || minutes <= 0 || minutes > WAVE_AHEAD_MIN) return []
    const out = flows.filter((f) => f.sourceZone === stage.id)
    const total = out.reduce((n, f) => n + f.moves, 0)
    const crowd = count(stage.id)
    const routes = out.flatMap((f) => {
      const zone = zones.find((z) => z.id === f.targetZone)
      const people = Math.round((crowd * f.moves) / total)
      return zone && people > 0 ? [{ zone, people, after: count(zone.id) + people }] : []
    })
    routes.sort((a, b) => b.people - a.people)
    return routes.length
      ? [{ set, stage, minutes: Math.ceil(minutes), routes: routes.slice(0, 3) }]
      : []
  })
}

export function centre(z: Zone) {
  const n = z.polygon.length
  return {
    x: z.polygon.reduce((s, p) => s + p.x, 0) / n,
    y: z.polygon.reduce((s, p) => s + p.y, 0) / n,
  }
}

// Mirror internal/engine: gateways under -95 dBm are dropped unless none is stronger,
// and the simulator puts gateways 1.5 m above the wrist.
const WEAK_DBM = -95
const SENSITIVITY_DBM = -100
const HEIGHT_M = 1.5

// gatewaysUsed is how many gateways the engine would position a bracelet at (x, y) from.
// 3 or more trilaterate, 2 give a point on a line, 1 gives the gateway position, 0 is unseen.
export type Antenna = Pick<Gateway, 'rssi1m' | 'pathLossN'> & {
  position?: { x: number; y: number }
}

export function gatewaysUsed(gateways: Antenna[], x: number, y: number) {
  let strong = 0,
    heard = 0
  for (const g of gateways) {
    if (!g.position) continue
    const d = Math.hypot(g.position.x - x, g.position.y - y, HEIGHT_M)
    const rssi = g.rssi1m - 10 * g.pathLossN * Math.log10(d)
    if (rssi >= SENSITIVITY_DBM) heard++
    if (rssi >= WEAK_DBM) strong++
  }
  return Math.min(3, Math.max(strong, Math.min(heard, 1)))
}
