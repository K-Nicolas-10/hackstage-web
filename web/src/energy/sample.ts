import { timestampMs } from '@bufbuild/protobuf/wkt'
import type { GetWrappedResponse } from '@/gen/hackstage/v1/wrapped_pb'

export type Energy = {
  active: number
  peak: number
  window: string
  stage: string
  artist?: string
  levels: number[]
  start: number
  from: string
  to: string
}

export function sampleEnergy(code: string, d: GetWrappedResponse): Energy | undefined {
  if (import.meta.env.MODE !== 'energy' || !['DEMO123456', 'FRIEND1234'].includes(code)) return
  const friend = code === 'FRIEND1234'
  const start = friend ? 38 : 64
  const levels = Array.from({ length: 72 }, (_, i) =>
    i >= start && i < start + 6
      ? (friend ? [86, 89, 87, 91, 90, 85] : [92, 96, 98, 93, 95, 90])[i - start]
      : Math.round(41 + 17 * Math.sin(i * 0.45) + 10 * Math.sin(i * 3) + 9 * Math.cos(i * 0.92)),
  )
  const peak = Math.round(levels.slice(start, start + 6).reduce((a, b) => a + b) / 6)
  const from = Date.UTC(2026, 6, 10, 15) + start * 300000
  const to = from + 1800000
  const stage = 'Main Stage'
  const set = d.night.find(
    (s) =>
      s.stage === stage &&
      s.startsAt &&
      s.endsAt &&
      timestampMs(s.startsAt) <= from &&
      timestampMs(s.endsAt) >= to,
  )
  const clock = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Bucharest',
  })
  return {
    active: friend ? 98 : 127,
    peak,
    window: clock.format(from) + ' – ' + clock.format(to),
    stage,
    artist: set?.artist,
    levels,
    start,
    from: '18:00',
    to: '00:00',
  }
}
