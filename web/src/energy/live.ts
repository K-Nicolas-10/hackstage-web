import { timestampMs } from '@bufbuild/protobuf/wkt'
import type { GetWrappedResponse } from '@/gen/hackstage/v1/wrapped_pb'
import type { Energy } from './sample'

const SLOT_MS = 300000

// liveEnergy reads the bracelet's recorded energy. It is undefined until the bracelet records a peak.
export function liveEnergy(d: GetWrappedResponse): Energy | undefined {
  const w = d.peakWindow
  if (!w?.startsAt || !w.endsAt || !d.energyFrom || !d.energyLevels.length) return
  const from = timestampMs(d.energyFrom)
  const clock = (ms: number) =>
    new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return {
    active: d.energeticMinutes,
    peak: w.energy,
    window: clock(timestampMs(w.startsAt)) + ' – ' + clock(timestampMs(w.endsAt)),
    stage: w.stage,
    artist: w.artist || undefined,
    levels: d.energyLevels,
    start: Math.round((timestampMs(w.startsAt) - from) / SLOT_MS),
    from: clock(from),
    to: clock(from + d.energyLevels.length * SLOT_MS),
  }
}
