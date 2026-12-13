import { expect, test } from 'vite-plus/test'
import { create } from '@bufbuild/protobuf'
import { ZoneSchema } from './gen/hackstage/v1/site_pb'
import {
  dispatch,
  distance,
  duration,
  initialStaff,
  nearestIdle,
  positionAt,
  resolve,
  stateOf,
  walkSeconds,
  type Staff,
} from './staff'

const zone = (id: bigint, x: number) =>
  create(ZoneSchema, {
    id,
    name: 'Z' + id,
    polygon: [
      { x, y: 0 },
      { x: x + 10, y: 0 },
      { x: x + 10, y: 10 },
      { x, y: 10 },
    ],
  })
const person = (id: number, x: number): Staff => ({
  id,
  name: 'S' + id,
  from: { x, y: 0 },
  to: { x, y: 0 },
  start: 0,
  ms: 0,
})

test('initial staff stand in zones and start idle', () => {
  const staff = initialStaff([zone(1n, 0), zone(2n, 100)])
  expect(staff).toHaveLength(8)
  expect(staff.every((s) => stateOf(s, 0) === 'idle')).toBe(true)
  expect(initialStaff([])).toEqual([])
})

test('dispatch sends the nearest idle person and leaves the rest', () => {
  const staff = [person(0, 0), person(1, 90), person(2, 200)]
  const next = dispatch(staff, zone(1n, 100), 1000)
  expect(next[1].zone).toBe(1n)
  expect(next[0]).toBe(staff[0])
  expect(next[2]).toBe(staff[2])
  expect(staff[1].zone).toBeUndefined()
})

test('a person walks to the zone, then stays on site', () => {
  const [, s] = dispatch([person(0, 0), person(1, 90)], zone(1n, 100), 1000)
  expect(stateOf(s, 1000)).toBe('en route')
  expect(positionAt(s, s.start + s.ms / 2).x).toBeCloseTo((s.from.x + s.to.x) / 2)
  expect(stateOf(s, s.start + s.ms)).toBe('on site')
  expect(positionAt(s, s.start + s.ms * 2)).toEqual(s.to)
})

test('busy staff are skipped and nobody is sent when all are busy', () => {
  const once = dispatch([person(0, 0), person(1, 90)], zone(1n, 100), 0)
  const twice = dispatch(once, zone(1n, 100), 0)
  expect(twice[0].zone).toBe(1n)
  expect(nearestIdle(twice, { x: 0, y: 0 }, 0)).toBeUndefined()
  expect(dispatch(twice, zone(1n, 100), 0)).toBe(twice)
})

test('resolve frees the person where they stand', () => {
  const [s] = dispatch([person(0, 0)], zone(1n, 100), 0)
  const [freed] = resolve([s], 0, s.ms / 2)
  expect(stateOf(freed, s.ms / 2)).toBe('idle')
  expect(freed.to).toEqual(positionAt(s, s.ms / 2))
})

test('walk time uses real walking speed', () => {
  expect(walkSeconds(52)).toBe(40)
  expect(duration(40)).toBe('40 s')
  expect(duration(80)).toBe('1 min 20 s')
  expect(distance({ ...person(0, 0), to: { x: 3, y: 4 } })).toBe(5)
})
