import { useLayoutEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { timestampFromMs, timestampMs } from '@bufbuild/protobuf/wkt'
import { historyApi, lineupApi } from '@/api'
import { useStream } from '@/stream'
import type { Performance } from '@/gen/hackstage/v1/wrapped_pb'
import type { Zone } from '@/gen/hackstage/v1/site_pb'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
// The history service serves at most one hour per request, at most one frame a minute.
const LOOKBACK = 12 * HOUR

type Sample = { at: number; count: number }
export type Standing = {
  set: Performance
  stage?: Zone
  average: number
  peak: number
  live: boolean
  progress: number
}

/** useStandings scores every set that has started tonight by its average tracked crowd. Live sets add the current count. */
export function useStandings(zones: Zone[]) {
  const { frame } = useStream()
  const lineup = useQuery({
    queryKey: ['lineup'],
    queryFn: ({ signal }) => lineupApi.listPerformances({}, { signal }),
    refetchInterval: 60000,
  })
  const now = frame?.at ? timestampMs(frame.at) : Date.now()
  const started = (lineup.data?.performances ?? []).filter(
    (p) => p.startsAt && p.endsAt && timestampMs(p.startsAt) <= now,
  )
  const from = Math.max(
    now - LOOKBACK,
    Math.min(now, ...started.map((p) => timestampMs(p.startsAt!))),
  )
  const fromMinute = Math.floor(from / MINUTE) * MINUTE
  const recorded = useQuery({
    queryKey: ['standings', fromMinute],
    enabled: started.length > 0,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const end = Date.now()
      const hours: Promise<Awaited<ReturnType<typeof historyApi.getFrames>>>[] = []
      for (let t = fromMinute; t < end; t += HOUR)
        hours.push(
          historyApi.getFrames(
            {
              from: timestampFromMs(t),
              to: timestampFromMs(Math.min(t + HOUR, end)),
              stepSeconds: 60,
            },
            { signal },
          ),
        )
      const byZone = new Map<bigint, Sample[]>()
      for (const { frames } of await Promise.all(hours))
        for (const f of frames)
          for (const z of f.zones) {
            const list = byZone.get(z.zoneId) ?? []
            list.push({ at: timestampMs(f.at!), count: z.count })
            byZone.set(z.zoneId, list)
          }
      return { byZone, until: end }
    },
  })
  // Live frames arrive every second. One sample a minute keeps the weight equal to the recorded history.
  const live = useRef(new Map<bigint, Sample[]>())
  if (frame?.at && recorded.data) {
    for (const z of frame.zones) {
      const list = live.current.get(z.zoneId) ?? []
      const last = list.at(-1)?.at ?? recorded.data.until
      if (now - last >= MINUTE) list.push({ at: now, count: z.count })
      live.current.set(z.zoneId, list)
    }
  }
  // Until the recorded hours land, live sets alone would rank as a misleading top three.
  const standings: Standing[] = (recorded.data ? started : []).flatMap((set) => {
    const start = timestampMs(set.startsAt!)
    const end = timestampMs(set.endsAt!)
    const playing = now < end
    const samples = [
      ...(recorded.data?.byZone.get(set.zoneId) ?? []),
      ...(live.current.get(set.zoneId) ?? []),
    ]
      .filter((s) => s.at >= start && s.at < end)
      .map((s) => s.count)
    if (playing && frame) samples.push(frame.zones.find((z) => z.zoneId === set.zoneId)?.count ?? 0)
    if (!samples.length) return []
    return [
      {
        set,
        stage: zones.find((z) => z.id === set.zoneId),
        average: samples.reduce((a, b) => a + b, 0) / samples.length,
        peak: Math.max(...samples),
        live: playing,
        progress: Math.min(1, (now - start) / (end - start)),
      },
    ]
  })
  standings.sort((a, b) => b.average - a.average)
  return {
    standings,
    loading: lineup.isPending || recorded.isPending,
    error: lineup.error ?? recorded.error,
  }
}

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Leaderboard ranks tonight's sets. When a live set overtakes another, the rows slide to their new places
 * and the climber says whom it passed.
 */
export function Leaderboard({
  standings,
  limit,
  columns = 1,
  selected,
  onSelect,
}: {
  standings: Standing[]
  limit: number
  columns?: number
  selected?: bigint
  onSelect?: (s: Standing) => void
}) {
  const list = useRef<HTMLOListElement>(null)
  const places = useRef(new Map<string, [number, number]>())
  const ranks = useRef(new Map<string, number>())
  const [passed, setPassed] = useState(new Map<string, string>())
  // The top sets, plus every live set below the cut so its climb stays visible.
  const shown = standings.filter((s, i) => i < limit || s.live)
  const order = shown.map((s) => String(s.set.id)).join()
  useLayoutEffect(() => {
    const rows = [...(list.current?.children ?? [])] as HTMLElement[]
    const climbs = new Map<string, string>()
    const moved = new Set<string>()
    standings.forEach((s, i) => {
      const id = String(s.set.id)
      const before = ranks.current.get(id)
      if (before !== undefined && before !== i) moved.add(id)
      if (s.live && before !== undefined && i < before)
        climbs.set(id, standings[i + 1]?.set.artist ?? '')
      ranks.current.set(id, i)
    })
    for (const row of rows) {
      const id = row.dataset.id!
      const place: [number, number] = [row.offsetLeft, row.offsetTop]
      const old = places.current.get(id)
      places.current.set(id, place)
      // Only a change of rank slides. A row that shifts because the list grew moves at once.
      if (!old || !moved.has(id) || (old[0] === place[0] && old[1] === place[1]) || still())
        continue
      const [dx, dy] = [old[0] - place[0], old[1] - place[1]]
      row.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
        duration: 400,
        easing: 'cubic-bezier(0.77, 0, 0.175, 1)',
      })
    }
    if (!climbs.size) return
    setPassed((p) => new Map([...p, ...climbs]))
    const timer = setTimeout(
      () => setPassed((p) => new Map([...p].filter(([id]) => !climbs.has(id)))),
      4000,
    )
    return () => clearTimeout(timer)
  }, [order])
  return (
    <ol
      className="leaderboard"
      ref={list}
      style={{ '--rows': Math.ceil(shown.length / columns) } as React.CSSProperties}
      data-columns={columns > 1 || undefined}
    >
      {shown.map((s) => {
        const id = String(s.set.id)
        const rank = standings.indexOf(s) + 1
        return (
          <li
            key={id}
            data-id={id}
            data-live={s.live || undefined}
            data-rose={passed.has(id) || undefined}
          >
            <button
              type="button"
              aria-pressed={selected !== undefined ? selected === s.set.zoneId : undefined}
              onClick={() => onSelect?.(s)}
            >
              <span className="rank">{rank}</span>
              <span className="who">
                {s.set.artist}
                <small>
                  {passed.has(id) ? 'Passed ' + passed.get(id) : (s.stage?.name ?? s.set.stage)}
                </small>
              </span>
              <span className="score">
                {s.average.toFixed(1)}
                <small>peak {s.peak}</small>
              </span>
              {s.live && (
                <i
                  className="setLine"
                  style={{ transform: `scaleX(${s.progress})` }}
                  aria-hidden="true"
                />
              )}
            </button>
          </li>
        )
      })}
    </ol>
  )
}
