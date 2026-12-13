import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { timestampFromMs, timestampMs } from '@bufbuild/protobuf/wkt'
import { stages, stageMetrics } from '@/energy/stages'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  Notification02Icon,
  Maximize01Icon,
  Minimize01Icon,
  SidebarLeft01Icon,
  Cancel01Icon,
  Wifi01Icon,
  UserGroupIcon,
  Activity01Icon,
  Time01Icon,
  ChartHistogramIcon,
} from '@hugeicons/core-free-icons'
import { analytics, grouped, lineupApi, siteOptions } from '@/api'
import { centre, waves, WAVE_AHEAD_MIN } from '@/forecast'
import { Count, Icon, MapPopover, Tool, Trend } from '@/common'
import { useStream } from '@/stream'
import { Status } from '@/feedback'
import { VenueMap, occupancy, attendance, capacityColor } from '@/map'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Progress } from '@/components/ui/progress'
import type { WatchResponse } from '@/gen/hackstage/v1/live_pb'
import type { Zone } from '@/gen/hackstage/v1/site_pb'

type LiveSearch = { zone?: string; gateway?: string }
export const Route = createFileRoute('/live')({
  component: Live,
  validateSearch: (search): LiveSearch => ({
    zone: /^[0-9]{1,19}$/.test(String(search.zone)) ? String(search.zone) : undefined,
    gateway: typeof search.gateway === 'string' ? search.gateway : undefined,
  }),
})

function Meter({
  zone,
  frame,
  samples,
}: {
  zone: Zone
  frame?: WatchResponse
  samples?: number[]
}) {
  const { count, color, percent } = occupancy(zone, frame)
  return (
    <div className="meter" style={{ '--primary': color } as React.CSSProperties}>
      <span>
        {zone.name}
        {!frame?.crowd && samples && <Trend samples={samples} label={zone.name + ' crowd'} />}
        <b>
          {frame ? <Count value={count} /> : '–'}
          <em>{zone.capacity ? ' / ' + zone.capacity : ''}</em>
        </b>
      </span>
      {percent !== undefined && (
        <Progress
          aria-label={zone.name}
          className="h-1 bg-white/10"
          value={Math.min(100, percent)}
        />
      )}
    </div>
  )
}

function Live() {
  const { data: site, error, refetch } = useQuery({ ...siteOptions, refetchInterval: 15000 })
  const { frame, status, history } = useStream()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const lineup = useQuery({
    queryKey: ['lineup'],
    queryFn: ({ signal }) => lineupApi.listPerformances({}, { signal }),
    refetchInterval: 60000,
  })
  const flows = useQuery({
    queryKey: ['flows'],
    queryFn: ({ signal }) =>
      analytics.getReport(
        { from: timestampFromMs(Date.now() - 8 * 3600000), to: timestampFromMs(Date.now()) },
        { signal },
      ),
    refetchInterval: 300000,
  })
  const [open, setOpen] = useState(() => innerWidth > 760)
  const [panel, setPanel] = useState(false)
  const [full, setFull] = useState(false)
  const [selected, setSelected] = useState<string | bigint>()
  useEffect(() => {
    function change() {
      setFull(!!document.fullscreenElement)
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (selected !== undefined) setSelected(undefined)
      else if (open && innerWidth <= 760) setOpen(false)
      else if (!document.fullscreenElement) setFull(false)
    }
    document.addEventListener('fullscreenchange', change)
    window.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('fullscreenchange', change)
      window.removeEventListener('keydown', escape)
    }
  }, [selected, open])
  useEffect(() => {
    const target = search.zone ? BigInt(search.zone) : search.gateway
    if (target === undefined) return
    setSelected(target)
    setPanel(false)
    if (innerWidth <= 760) setOpen(false)
    void navigate({ to: '/live', search: {}, replace: true })
  }, [search.zone, search.gateway, navigate])
  if (!site) return <Status label="Loading map…" error={error} retry={() => void refetch()} />
  const health = (id: string) => frame?.gateways.find((g) => g.gatewayId === id)
  const online = frame?.gateways.filter((g) => g.online).length
  const zone = site.zones.find((z) => z.id === selected)
  const gateway = site.gateways.find((g) => g.id === selected)
  const device = gateway && health(gateway.id)
  const choose = (id?: string | bigint) => {
    setPanel(false)
    setSelected(id)
    if (innerWidth <= 760) setOpen(false)
  }
  const time = frame?.at
    ? new Date(Number(frame.at.seconds) * 1000).toLocaleTimeString('en-GB', {
        timeZone: site.timezone,
      })
    : '—'
  const count = attendance(frame)
  const alerts = frame?.alerts ?? []
  const influxes = frame?.influxes ?? []
  const offline = frame?.gateways.filter((g) => !g.online) ?? []
  const zoneCount = (id: bigint) => frame?.zones.find((z) => z.zoneId === id)?.count ?? 0
  const percent = (r: { zone: Zone; after: number }) =>
    r.zone.capacity ? Math.floor((r.after * 100) / r.zone.capacity) : undefined
  const upcoming = frame
    ? waves(
        lineup.data?.performances ?? [],
        site.zones,
        flows.data?.flows ?? [],
        zoneCount,
        timestampMs(frame.at!),
      )
    : []
  const crowding = upcoming.filter((w) => w.routes.some((r) => (percent(r) ?? 0) >= 80))
  const arrows = upcoming.flatMap((w) =>
    w.routes.slice(0, 2).map((r, i) => ({
      from: centre(w.stage),
      to: centre(r.zone),
      label: '+' + r.people + (i ? '' : ' · ' + w.minutes + ' min'),
      color: capacityColor(percent(r)),
    })),
  )
  const notices = alerts.length + influxes.length + offline.length + crowding.length
  const name = (id: bigint) => site.zones.find((z) => z.id === id)?.name ?? 'Zone ' + id
  const now = frame?.at ? timestampMs(frame.at) : Date.now()
  const artists = (lineup.data?.performances ?? [])
    .flatMap((set) => {
      if (
        !set.startsAt ||
        !set.endsAt ||
        timestampMs(set.startsAt) > now ||
        timestampMs(set.endsAt) <= now
      )
        return []
      const stage = site.zones.find((z) => z.id === set.zoneId)
      if (!stage) return []
      const tracked = frame?.zones.find((z) => z.zoneId === stage.id)?.count ?? 0
      return [{ set, stage, tracked }]
    })
    .sort((a, b) => b.tracked - a.tracked)
  const current = artists.find((a) => a.stage.id === selected)
  const stageIndex = stages.findIndex((s) => s.name === zone?.name)
  const metrics =
    current && stageIndex >= 0 && !site.eventMode
      ? stageMetrics(stageIndex, (now - timestampMs(current.set.startsAt!)) / 60000)
      : undefined
  const critical = alerts.some((a) => a.criticalAt)
  return (
    <main className={'live ' + (full ? 'full' : '')}>
      <div className="toolbar">
        <Tool
          title="Toggle sidebar"
          icon={SidebarLeft01Icon}
          onClick={() => setOpen(!open)}
          active={open}
        />
        <h1>{site.name}</h1>
        <span className={'badge ' + (status === 'Live' ? 'online' : '')}>{status}</span>
        <div className="stats">
          <span>
            <Icon icon={UserGroupIcon} />
            <Count value={count} /> <em>tracked</em>
          </span>
          <span>
            <Icon icon={Wifi01Icon} />
            {online ?? '–'}/{site.gateways.length} <em>online</em>
          </span>
        </div>
        <MapPopover
          label="Live notices"
          className="noticePanel"
          open={panel}
          onOpenChange={setPanel}
          trigger={
            <button
              className={'notices ' + (critical ? 'critical' : notices ? 'warning' : '')}
              aria-label={notices + ' live notices'}
            >
              <Icon icon={Notification02Icon} />
              {notices}
            </button>
          }
        >
          <div className="flex items-center justify-between">
            <h2>Live notices</h2>
            <Tool title="Close notices" icon={Cancel01Icon} onClick={() => setPanel(false)} />
          </div>
          {!frame ? (
            <p className="muted">Waiting for live data…</p>
          ) : (
            !notices && <p className="muted">No active warnings</p>
          )}
          {alerts.length > 0 && <h3>Capacity alerts</h3>}
          {alerts.map((a) => (
            <button key={a.zoneId} className="row" onClick={() => choose(a.zoneId)}>
              <span>
                {name(a.zoneId)}
                <small>
                  Peak {a.peakCount} ·{' '}
                  {frame?.zones.find((z) => z.zoneId === a.zoneId)?.count ||
                    (frame?.crowd ? '<5' : 0)}{' '}
                  now
                </small>
              </span>
              <b className={a.criticalAt ? 'critical' : 'warning'}>
                {a.criticalAt ? 'Critical' : 'Warning'}
              </b>
            </button>
          ))}
          {influxes.length > 0 && <h3>Rapid arrivals</h3>}
          {influxes.map((i) => (
            <button className="row" key={i.zoneId} onClick={() => choose(i.zoneId)}>
              {name(i.zoneId)}
              <b className="warning">+{i.increase} in 1 min</b>
            </button>
          ))}
          {upcoming.length > 0 && <h3>Set ends · next {WAVE_AHEAD_MIN} min</h3>}
          {upcoming.map((w) => (
            <button className="row" key={String(w.set.id)} onClick={() => choose(w.stage.id)}>
              <span>
                {w.set.artist} · {w.stage.name}
                <small>
                  {w.routes
                    .map(
                      (r) =>
                        r.people +
                        ' to ' +
                        r.zone.name +
                        (r.zone.capacity ? ' (' + percent(r) + '%)' : ''),
                    )
                    .join(' · ')}
                </small>
              </span>
              <b className={crowding.includes(w) ? 'warning' : ''}>in {w.minutes} min</b>
            </button>
          ))}
          {offline.length > 0 && <h3>Gateway health</h3>}
          {offline.map((g) => (
            <button className="row" key={g.gatewayId} onClick={() => choose(g.gatewayId)}>
              {g.gatewayId}
              <b className="warning">Offline</b>
            </button>
          ))}
        </MapPopover>
        <time>{time}</time>
        <Tool
          title={full ? 'Exit presentation' : 'Presentation mode'}
          icon={full ? Minimize01Icon : Maximize01Icon}
          onClick={() => {
            if (full) {
              if (document.fullscreenElement) void document.exitFullscreen()
              setFull(false)
            } else {
              setFull(true)
              setOpen(false)
              void document.documentElement.requestFullscreen?.().catch(() => {})
            }
          }}
        />
      </div>
      <div className="workspace">
        <div className="sidebar" data-open={open} inert={!open}>
          <aside>
            <div className="summary">
              <span className="eyebrow">
                <Icon icon={Activity01Icon} size={16} /> Active bracelets
              </span>
              <strong>
                <Count value={count} />
              </strong>
              {grouped(site) ? (
                <p className="muted">
                  Counts round down to groups of five. Small groups stay hidden.
                </p>
              ) : (
                <p className="muted">
                  {frame ? frame.zones.reduce((n, z) => n + z.count, 0) : '–'} in zones <em>·</em>{' '}
                  {frame?.bracelets.filter((b) => !b.zoneId).length ?? '–'} between zones
                </p>
              )}
            </div>
            <section className="liveArtists">
              <div>
                <h2>On stage</h2>
                <Link to="/intelligence">Artist report →</Link>
              </div>
              {artists.length ? (
                <>
                  <p>Ranked by tracked crowd</p>
                  {artists.map(({ set, stage }, i) => (
                    <button
                      key={String(set.id)}
                      aria-pressed={selected === stage.id}
                      onClick={() => choose(stage.id)}
                    >
                      <span>{frame ? i + 1 : '–'}</span>
                      <div>
                        {set.artist}
                        <small>{stage.name}</small>
                      </div>
                      <b>{frame ? <Count value={occupancy(stage, frame).count} /> : '–'}</b>
                    </button>
                  ))}
                </>
              ) : (
                <p>
                  {lineup.isError
                    ? 'Lineup unavailable'
                    : lineup.isPending
                      ? 'Loading lineup…'
                      : 'No sets playing now'}
                </p>
              )}
            </section>
            <Tabs defaultValue="zones">
              <TabsList className="w-full">
                <TabsTrigger value="zones">Zones · {site.zones.length}</TabsTrigger>
                <TabsTrigger value="gateways">Gateways · {site.gateways.length}</TabsTrigger>
              </TabsList>
              <TabsContent value="zones">
                {site.zones.map((z) => (
                  <button
                    key={z.id}
                    className="row"
                    aria-pressed={z.id === selected}
                    onClick={() => choose(z.id)}
                  >
                    <Meter zone={z} frame={frame} samples={history.get(z.id)} />
                  </button>
                ))}
                {!site.zones.length && <p>No zones configured.</p>}
              </TabsContent>
              <TabsContent value="gateways">
                {site.gateways.map((g) => (
                  <button
                    key={g.id}
                    className="row"
                    aria-pressed={g.id === selected}
                    onClick={() => choose(g.id)}
                  >
                    {g.id}
                    <span className={health(g.id)?.online ? 'online' : 'muted'}>
                      {!frame ? '–' : health(g.id)?.online ? 'Online' : 'Offline'}
                    </span>
                  </button>
                ))}
              </TabsContent>
            </Tabs>
          </aside>
        </div>
        <section className="canvas">
          <VenueMap
            site={site}
            frame={frame}
            selected={selected}
            onSelect={choose}
            arrows={arrows}
          />
          <AnimatePresence>
            {(zone || gateway) && (
              <motion.section
                className="details glass"
                key={String(selected)}
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.12 } }}
                transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
              >
                <div className="flex items-center justify-between">
                  <span className="eyebrow">{zone?.kind ?? 'Gateway'}</span>
                  <Tool
                    title="Close details"
                    icon={Cancel01Icon}
                    onClick={() => setSelected(undefined)}
                  />
                </div>
                {zone && (
                  <>
                    <h2>{zone.name}</h2>
                    {current && <p className="text-primary">{current.set.artist}</p>}
                    <strong style={{ color: occupancy(zone, frame).color }}>
                      {frame ? <Count value={occupancy(zone, frame).count} /> : '–'}
                    </strong>{' '}
                    tracked
                    <p>
                      {zone.capacity && frame && !frame.crowd
                        ? occupancy(zone, frame).percent + '% of ' + zone.capacity + ' capacity'
                        : 'Capacity ' + (zone.capacity ?? 'not set')}
                    </p>
                    <p className="muted">
                      Fallback for {site.gateways.filter((g) => g.zoneId === zone.id).length}{' '}
                      gateways
                    </p>
                    <div className="detailLinks">
                      <Link
                        to="/replay"
                        search={{
                          at: Math.floor((now - 15 * 60_000) / 10_000) * 10_000,
                          zone: String(zone.id),
                        }}
                      >
                        <Icon icon={Time01Icon} size={15} />
                        Replay last 15 min
                      </Link>
                      <Link to="/analytics" search={{ zone: String(zone.id) }}>
                        <Icon icon={ChartHistogramIcon} size={15} />
                        Zone analytics
                      </Link>
                    </div>
                    {metrics && (
                      <div className="stageMetrics">
                        <span className="eyebrow">Simulated set metrics</span>
                        <p>
                          <b>{metrics.score}/100</b> energy · <b>{metrics.retained}%</b> retained
                        </p>
                      </div>
                    )}
                  </>
                )}
                {gateway && (
                  <>
                    <h2>{gateway.id}</h2>
                    <p className={device?.online ? 'online' : ''}>
                      {!frame ? 'Waiting' : device?.online ? 'Online' : 'Offline'}
                    </p>
                    <p>Firmware · {device?.firmwareVersion || 'Unknown'}</p>
                    <p>
                      Last seen ·{' '}
                      {device?.lastSeenAt
                        ? new Date(Number(device.lastSeenAt.seconds) * 1000).toLocaleTimeString(
                            'en-GB',
                            { timeZone: site.timezone },
                          )
                        : 'Never'}
                    </p>
                    <p>Uptime · {(Number(device?.uptimeMs ?? 0n) / 1000) | 0}s</p>
                  </>
                )}
              </motion.section>
            )}
          </AnimatePresence>
        </section>
      </div>
    </main>
  )
}
