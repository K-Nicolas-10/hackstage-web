import { expect, test } from 'vite-plus/test'
import { create } from '@bufbuild/protobuf'
import { timestampFromMs } from '@bufbuild/protobuf/wkt'
import { ZoneFlowSchema } from './gen/hackstage/v1/analytics_pb'
import { ZoneSchema } from './gen/hackstage/v1/site_pb'
import { PerformanceSchema } from './gen/hackstage/v1/wrapped_pb'
import { gatewaysUsed, waves } from './forecast'

const square = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
]
const zones = [1n, 2n, 3n].map((id) => create(ZoneSchema, { id, name: 'Z' + id, polygon: square }))
const flows = [
  create(ZoneFlowSchema, { sourceZone: 1n, targetZone: 2n, moves: 30 }),
  create(ZoneFlowSchema, { sourceZone: 1n, targetZone: 3n, moves: 10 }),
]
const counts: Record<string, number> = { 1: 40, 2: 5, 3: 0 }
const setEnding = (minutes: number) =>
  create(PerformanceSchema, { zoneId: 1n, endsAt: timestampFromMs(minutes * 60000) })

test('splits the stage crowd by recorded flows when the set ends soon', () => {
  const [wave] = waves([setEnding(8)], zones, flows, (id) => counts[String(id)], 0)
  expect(wave.minutes).toBe(8)
  expect(wave.routes.map((r) => [r.zone.id, r.people, r.after])).toEqual([
    [2n, 30, 35],
    [3n, 10, 10],
  ])
})

test('ignores sets that ended or end later than the horizon', () => {
  const sets = [setEnding(-1), setEnding(16)]
  expect(waves(sets, zones, flows, (id) => counts[String(id)], 0)).toEqual([])
})

test('counts gateways the engine would use', () => {
  const g = (x: number) => ({ position: { x, y: 0 }, rssi1m: -59, pathLossN: 2.5 })
  expect(gatewaysUsed([g(0), g(10), g(20)], 10, 0)).toBe(3)
  expect(gatewaysUsed([g(0)], 40, 0)).toBe(1)
  expect(gatewaysUsed([g(0)], 1000, 0)).toBe(0)
})
