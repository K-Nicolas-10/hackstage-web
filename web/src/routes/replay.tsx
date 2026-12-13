import { createFileRoute } from '@tanstack/react-router'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { timestampFromMs, timestampMs } from '@bufbuild/protobuf/wkt'
import { memo, useEffect, useState } from 'react'
import {
  PlayIcon,
  PauseIcon,
  RefreshIcon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
} from '@hugeicons/core-free-icons'
import { analytics, historyApi, message, query, siteOptions } from '@/api'
import { VenueMap, occupancy, attendance } from '@/map'
import { Icon, Tool } from '@/common'
import { Status } from '@/feedback'
import { Button } from '@/components/ui/button'
import type { GetSiteResponse } from '@/gen/hackstage/v1/site_pb'

type ReplaySearch = { at?: number; zone?: string }
export const Route = createFileRoute('/replay')({
  component: Replay,
  validateSearch: (search): ReplaySearch => ({
    at: typeof search.at === 'number' && Number.isSafeInteger(search.at) ? search.at : undefined,
    zone: /^[0-9]{1,19}$/.test(String(search.zone)) ? String(search.zone) : undefined,
  }),
})
const span = 8 * 3600_000
const step = 10000
const chunk = 120 * step

function windowQuery(start: number) {
  return queryOptions({
    queryKey: ['frames', start],
    queryFn: ({ signal }) =>
      historyApi.getFrames(
        {
          from: timestampFromMs(start),
          to: timestampFromMs(start + chunk),
          stepSeconds: step / 1000,
        },
        { signal },
      ),
    staleTime: 60000,
    gcTime: 30000,
  })
}

function Replay() {
  const { at, zone } = Route.useSearch()
  const site = useQuery(siteOptions)
  const range = useQuery({
    queryKey: ['recording'],
    queryFn: () => historyApi.getRange({}),
    refetchOnWindowFocus: false,
    refetchInterval: (q) => (q.state.data?.first ? false : 10000),
  })
  if (!site.data || !range.data)
    return (
      <Status
        label="Loading recording…"
        error={range.error ?? site.error}
        retry={() => {
          void range.refetch()
          void site.refetch()
        }}
      />
    )
  const { first, last } = range.data
  if (!first || !last)
    return (
      <div className="center flex-col gap-3">
        <h2>No recorded positions yet</h2>
        <p className="muted">Replay will appear when bracelets start reporting.</p>
      </div>
    )
  if (at !== undefined && (at < timestampMs(first) || at > timestampMs(last) + step))
    return (
      <div className="center flex-col gap-3">
        <h2>No recording at this time</h2>
        <Button onClick={() => void range.refetch()}>Refresh</Button>
      </div>
    )
  return (
    <Player
      site={site.data}
      first={timestampMs(first)}
      last={timestampMs(last)}
      refresh={() => {
        void query.invalidateQueries({ queryKey: ['frames'] })
        void range.refetch()
      }}
      initialTime={at === undefined ? undefined : Math.min(at, timestampMs(last))}
      initialZone={zone}
      key={[timestampMs(last), at, zone].join('-')}
    />
  )
}

const Activity = memo(function Activity({ start, end }: { start: number; end: number }) {
  const stepSeconds = Math.max(1, Math.ceil((end - start + 1) / 240000))
  const size = Math.ceil((end - start + 1) / (1000 * stepSeconds))
  const activity = useQuery({
    queryKey: ['activity', start, end],
    queryFn: ({ signal }) =>
      historyApi.getActivity(
        { from: timestampFromMs(start), to: timestampFromMs(end + 1), stepSeconds },
        { signal },
      ),
    staleTime: Infinity,
  })
  if (activity.error) return <small className="activity muted">Attendance unavailable</small>
  if (!activity.data) return null
  const samples = activity.data.samples
  const peak = Math.max(1, ...samples.map((s) => s.peak))
  return (
    <svg
      className="activity"
      viewBox={'0 0 ' + size + ' ' + peak}
      preserveAspectRatio="none"
      role="img"
      aria-label={'Recorded attendance peaked at ' + peak + ' bracelets'}
    >
      {samples.map((s) => {
        const x = Math.round((timestampMs(s.at!) - start) / (1000 * stepSeconds))
        return <rect key={x} x={x} y={peak - s.peak} width=".86" height={s.peak} />
      })}
    </svg>
  )
})

function Incidents({
  site,
  start,
  end,
  clock,
  jump,
}: {
  site: GetSiteResponse
  start: number
  end: number
  clock: (t: number) => string
  jump: (at: number, zone: bigint) => void
}) {
  const report = useQuery({
    queryKey: ['replayAlerts', start, end],
    queryFn: ({ signal }) =>
      analytics.getReport({ from: timestampFromMs(start), to: timestampFromMs(end) }, { signal }),
    staleTime: 60000,
  })
  return report.data?.alerts.map((a) => {
    const at = timestampMs(a.criticalAt ?? a.openedAt!)
    if (at < start || at > end) return null
    const name = site.zones.find((z) => z.id === a.zoneId)?.name ?? 'Zone'
    const label =
      name + (a.criticalAt ? ' at full capacity ' : ' reached 80% of capacity ') + 'at ' + clock(at)
    return (
      <button
        key={String(a.zoneId) + ':' + at}
        className={'incident ' + (a.criticalAt ? 'critical' : 'warning')}
        style={{ left: ((at - start) / Math.max(1, end - start)) * 100 + '%' }}
        aria-label={label}
        title={label}
        onClick={() => jump(at, a.zoneId)}
      />
    )
  })
}

function Player({
  site,
  first,
  last,
  refresh,
  initialTime,
  initialZone,
}: {
  initialTime?: number
  initialZone?: string
  site: GetSiteResponse
  first: number
  last: number
  refresh: () => void
}) {
  const [page, setPage] = useState(
    initialTime === undefined
      ? 0
      : Math.min(
          Math.max(0, Math.ceil((last - first) / span) - 1),
          Math.floor((last - initialTime) / span),
        ),
  )
  const end = last - page * span
  const start = Math.max(first, end - span)
  const [cursor, setCursor] = useState(initialTime ?? start)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(60)
  const [selected, setSelected] = useState<bigint | undefined>(
    initialZone ? BigInt(initialZone) : undefined,
  )
  const windowStart = Math.floor(cursor / chunk) * chunk
  const frames = useQuery(windowQuery(windowStart))
  const frame = frames.data?.frames.find(
    (f) => f.at && Math.floor(timestampMs(f.at) / step) === Math.floor(cursor / step),
  )
  const zone = site.zones.find((z) => z.id === selected)
  const clock = (t: number, seconds = false) =>
    new Date(t).toLocaleTimeString('en-GB', {
      timeZone: site.timezone,
      hour: '2-digit',
      minute: '2-digit',
      second: seconds ? '2-digit' : undefined,
    })
  const date = new Date(cursor).toLocaleDateString('en-GB', {
    timeZone: site.timezone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
  useEffect(() => {
    if (!playing || !frames.data || frames.error) return
    if (windowStart + chunk <= end) void query.prefetchQuery(windowQuery(windowStart + chunk))
    let tick = performance.now()
    const id = window.setInterval(() => {
      const now = performance.now()
      const delta = (now - tick) * speed
      tick = now
      setCursor((t) => Math.min(end, t + delta))
    }, 50)
    return () => clearInterval(id)
  }, [playing, frames.data, frames.error, speed, windowStart, end])
  useEffect(() => {
    if (cursor >= end) setPlaying(false)
  }, [cursor, end])
  function seek(track: HTMLElement, x: number) {
    const rect = track.getBoundingClientRect()
    const fraction = Math.min(1, Math.max(0, (x - rect.left) / rect.width))
    setCursor(start + fraction * (end - start))
  }
  function move(next: number) {
    setPlaying(false)
    setPage(next)
    setCursor(Math.max(first, last - (next + 1) * span))
  }
  const progress = ((cursor - start) / Math.max(1, end - start)) * 100
  return (
    <main className="live replay">
      <div className="toolbar">
        <h1>Replay</h1>
        <span className="badge">Recorded</span>
        <div className="period">
          <Button
            size="icon"
            variant="ghost"
            aria-label="Previous eight hours"
            disabled={start <= first}
            onClick={() => move(page + 1)}
          >
            <Icon icon={ArrowLeft01Icon} />
          </Button>
          {date}
          <Button
            size="icon"
            variant="ghost"
            aria-label="Next eight hours"
            disabled={!page}
            onClick={() => move(page - 1)}
          >
            <Icon icon={ArrowRight01Icon} />
          </Button>
        </div>
        <div className="stats">{attendance(frame)} tracked</div>
        <Tool icon={RefreshIcon} title="Load latest recording" onClick={refresh} />
      </div>
      <section className="canvas">
        <VenueMap
          replay
          site={site}
          frame={frame}
          selected={selected}
          onSelect={(id) => setSelected(typeof id === 'bigint' ? id : undefined)}
        />
        {!frame && (
          <div className="empty">
            {frames.error ? (
              <>
                <p>{message(frames.error)}</p>
                <Button onClick={() => void frames.refetch()}>Retry</Button>
              </>
            ) : frames.isPending ? (
              'Loading frames…'
            ) : (
              'No positions in this interval'
            )}
          </div>
        )}
        {frame && zone && (
          <button className="glass focusZone" onClick={() => setSelected(undefined)}>
            {zone.name} · {occupancy(zone, frame).count} tracked{' '}
            {zone.capacity && !frame.crowd ? ' · ' + occupancy(zone, frame).percent + '%' : ''} ×
          </button>
        )}
      </section>
      <footer className="transport">
        <Button
          size="icon-lg"
          aria-label={playing ? 'Pause' : 'Play'}
          disabled={start === end}
          onClick={() => {
            if (cursor >= end) setCursor(start)
            setPlaying(!playing)
          }}
        >
          <Icon icon={playing ? PauseIcon : PlayIcon} />
        </Button>
        <output>{clock(cursor, true)}</output>
        <div
          className="scrubber"
          onPointerDown={(e) => {
            if (e.target !== e.currentTarget) return
            e.currentTarget.setPointerCapture(e.pointerId)
            setPlaying(false)
            seek(e.currentTarget, e.clientX)
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(e.currentTarget, e.clientX)
          }}
        >
          <Activity start={start} end={end} />
          <Incidents
            site={site}
            start={start}
            end={end}
            clock={clock}
            jump={(at, zone) => {
              setPlaying(false)
              setCursor(at)
              setSelected(zone)
            }}
          />
          <i style={{ left: progress + '%' }} />
          <input
            aria-label="Recording time"
            aria-valuetext={clock(cursor, true)}
            type="range"
            min={start}
            max={end}
            step={1}
            value={cursor}
            style={{
              background:
                'linear-gradient(to right,var(--text) ' +
                progress +
                '%, var(--control) ' +
                progress +
                '%)',
            }}
            onChange={(e) => {
              setPlaying(false)
              setCursor(e.target.valueAsNumber)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault()
                setPlaying(false)
                setCursor(
                  Math.max(start, Math.min(end, cursor + (e.key === 'ArrowRight' ? step : -step))),
                )
              }
            }}
          />
          <div>
            {Array.from({ length: 5 }, (_, i) => (
              <span key={i}>{clock(start + ((end - start) * i) / 4, end - start < 300000)}</span>
            ))}
          </div>
        </div>
        <select
          aria-label="Playback speed"
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value))}
        >
          {[1, 10, 30, 60, 100].map((v) => (
            <option key={v} value={v}>
              {v}×
            </option>
          ))}
        </select>
      </footer>
    </main>
  )
}
