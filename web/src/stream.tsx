import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { timestampFromMs, timestampMs } from '@bufbuild/protobuf/wkt'
import { historyApi, live, siteOptions } from '@/api'
import { notify } from '@/feedback'
import type { WatchResponse } from '@/gen/hackstage/v1/live_pb'

const SAMPLE_MS = 10_000
const HISTORY_MS = 10 * 60_000

type Stream = {
  frame?: WatchResponse
  status: string
  /** History holds one zone count per ten seconds, oldest first, for the last ten minutes. */
  history: Map<bigint, number[]>
}
const Context = createContext<Stream>({ status: 'Connecting', history: new Map() })

export function useStream() {
  return useContext(Context)
}

function useWatch() {
  const [frame, setFrame] = useState<WatchResponse>()
  const [status, setStatus] = useState('Connecting')
  useEffect(() => {
    let stopped = false,
      timer: number,
      watchdog: number
    let stream: AbortController
    async function connect() {
      stream = new AbortController()
      const reset = () => {
        clearTimeout(watchdog)
        watchdog = window.setTimeout(() => stream.abort(), 10000)
      }
      reset()
      try {
        for await (const snapshot of live.watch({}, { signal: stream.signal })) {
          if (stopped) return
          reset()
          setFrame(snapshot)
          setStatus('Live')
        }
      } catch {
        if (stopped) return
      }
      clearTimeout(watchdog)
      if (!stopped) {
        setStatus('Reconnecting')
        setFrame(undefined)
        timer = window.setTimeout(connect, 2000)
      }
    }
    void connect()
    return () => {
      stopped = true
      clearTimeout(timer)
      clearTimeout(watchdog)
      stream.abort()
    }
  }, [])
  return { frame, status }
}

function useHistory(frame?: WatchResponse) {
  const [history] = useState(() => new Map<bigint, { at: number; count: number }[]>())
  const [, setVersion] = useState(0)
  const seeded = useRef(false)
  useEffect(() => {
    if (seeded.current) return
    seeded.current = true
    const now = Date.now()
    historyApi
      .getFrames({
        from: timestampFromMs(now - HISTORY_MS),
        to: timestampFromMs(now),
        stepSeconds: SAMPLE_MS / 1000,
      })
      .then(({ frames }) => {
        for (const f of frames) for (const z of f.zones) add(z.zoneId, timestampMs(f.at!), z.count)
        setVersion((v) => v + 1)
      })
      .catch(() => {})
  }, [])
  function add(zone: bigint, at: number, count: number) {
    const samples = history.get(zone) ?? []
    const last = samples.at(-1)
    if (last && Math.floor(last.at / SAMPLE_MS) === Math.floor(at / SAMPLE_MS)) last.count = count
    else if (!last || at > last.at) samples.push({ at, count })
    while (samples.length && samples[0].at < at - HISTORY_MS) samples.shift()
    history.set(zone, samples)
  }
  if (frame?.at) {
    const at = timestampMs(frame.at)
    for (const z of frame.zones) add(z.zoneId, at, z.count)
  }
  return new Map([...history].map(([zone, samples]) => [zone, samples.map((s) => s.count)]))
}

/** AlertWatcher raises a toast for each notice that appears after the first frame. */
const influxCooldown = 5 * 60_000

function AlertWatcher({ frame }: { frame?: WatchResponse }) {
  const navigate = useNavigate()
  const site = useQuery(siteOptions)
  const seen = useRef<Set<string>>(undefined)
  const influxAt = useRef(new Map<bigint, number>())
  useEffect(() => {
    if (!frame || !site.data) return
    const name = (id: bigint) => site.data.zones.find((z) => z.id === id)?.name ?? 'Zone ' + id
    const view = (search: { zone?: string; gateway?: string }) => ({
      label: 'View',
      run: () => void navigate({ to: '/live', search }),
    })
    const current = new Map<string, () => void>()
    for (const a of frame.alerts) {
      const zone = String(a.zoneId)
      current.set('alert' + zone + ':' + timestampMs(a.openedAt!), () =>
        notify(name(a.zoneId) + ' reached 80% of capacity', 'warning', view({ zone })),
      )
      if (a.criticalAt)
        current.set('critical' + zone + ':' + timestampMs(a.criticalAt), () =>
          notify(name(a.zoneId) + ' is at full capacity', 'critical', view({ zone })),
        )
    }
    for (const i of frame.influxes) {
      const zone = String(i.zoneId)
      current.set('influx' + zone, () => {
        // Influx forecasts flicker between frames. A cooldown keeps one zone from flooding the toasts.
        if (Date.now() - (influxAt.current.get(i.zoneId) ?? 0) < influxCooldown) return
        influxAt.current.set(i.zoneId, Date.now())
        notify(
          '+' + i.increase + ' arriving at ' + name(i.zoneId) + ' in 1 min',
          'warning',
          view({ zone }),
        )
      })
    }
    for (const g of frame.gateways)
      if (!g.online)
        current.set('offline' + g.gatewayId, () =>
          notify(
            'Gateway ' + g.gatewayId + ' went offline',
            'critical',
            view({ gateway: g.gatewayId }),
          ),
        )
    if (seen.current) for (const [key, raise] of current) if (!seen.current.has(key)) raise()
    seen.current = new Set(current.keys())
  }, [frame, site.data, navigate])
  return null
}

function FeedStatus({ status }: { status: string }) {
  const lost = status === 'Reconnecting'
  const previous = useRef(status)
  useEffect(() => {
    if (previous.current === 'Reconnecting' && status === 'Live') notify('Live feed restored')
    previous.current = status
  }, [status])
  return (
    <>
      <div className="feedStatus" data-visible={lost} aria-hidden="true">
        <span className="spinner" />
        Reconnecting to the live feed…
      </div>
      <span className="sr-only" role="status">
        {lost ? 'Reconnecting to the live feed' : ''}
      </span>
    </>
  )
}

export function StreamProvider({ children }: { children: ReactNode }) {
  const { frame, status } = useWatch()
  const history = useHistory(frame)
  return (
    <Context.Provider value={{ frame, status, history }}>
      <AlertWatcher frame={frame} />
      <FeedStatus status={status} />
      {children}
    </Context.Provider>
  )
}
