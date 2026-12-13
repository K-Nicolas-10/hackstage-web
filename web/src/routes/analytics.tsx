import { createFileRoute, Link } from '@tanstack/react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { timestampFromMs, timestampMs, type Timestamp } from '@bufbuild/protobuf/wkt'
import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  MapsIcon,
  RefreshIcon,
} from '@hugeicons/core-free-icons'
import { analytics, siteOptions, message } from '@/api'
import { Tool, Icon, Glide } from '@/common'
import { Button } from '@/components/ui/button'
import { Flows, colors } from '@/flows'
import type { GetReportResponse, ZoneStats } from '@/gen/hackstage/v1/analytics_pb'
import type { GetSiteResponse } from '@/gen/hackstage/v1/site_pb'

type AnalyticsSearch = { zone?: string }
export const Route = createFileRoute('/analytics')({
  component: Analytics,
  validateSearch: (search): AnalyticsSearch => ({
    zone: /^[0-9]{1,19}$/.test(String(search.zone)) ? String(search.zone) : undefined,
  }),
})
const hour = 3600000
function duration(s: number) {
  const rounded = Math.round(s)
  return rounded < 60 ? rounded + 's' : Math.floor(rounded / 60) + 'm ' + (rounded % 60) + 's'
}
function dwell(z: ZoneStats | undefined, p90 = false) {
  return z?.completed ? duration(p90 ? z.p90Seconds : z.medianSeconds) : '—'
}
function stamp(t: number, tz: string) {
  return new Date(t).toLocaleString('en-GB', {
    timeZone: tz,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}
function Analytics() {
  const focus = Route.useSearch().zone
  const [hours, setHours] = useState(8)
  const [until, setUntil] = useState<number>()
  const { data: site, error } = useQuery(siteOptions)
  const report = useQuery({
    queryKey: ['analytics', hours, until, site?.eventMode],
    enabled: !!site,
    queryFn: async ({ signal }) => {
      const now = until ?? Date.now()
      const end = site?.eventMode ? Math.floor(now / hour) * hour : now
      const start = end - hours * hour
      const data = await analytics.getReport(
        { from: timestampFromMs(start), to: timestampFromMs(end) },
        { signal },
      )
      return { data, start, end }
    },
    refetchInterval: until ? false : 30000,
    placeholderData: keepPreviousData,
  })
  const window = report.data
  return (
    <main className="analytics" aria-busy={report.isPlaceholderData}>
      <div className="reportTop">
        <div>
          <h1>Analytics</h1>
          <p>
            {window && site
              ? stamp(window.start, site.timezone) +
                ' – ' +
                stamp(window.end, site.timezone) +
                ' · ' +
                site.timezone
              : 'Festival activity'}
          </p>
        </div>
        <div className="reportActions flex-wrap">
          <Button asChild variant="outline">
            <Link to="/intelligence">Organizer intelligence →</Link>
          </Button>
          <Tool
            title="Previous window"
            icon={ArrowLeft01Icon}
            onClick={() => setUntil(window?.start)}
          />
          <div className="options">
            {[1, 8, 24, 168].map((h) => (
              <button
                key={h}
                aria-pressed={hours === h}
                onClick={() => {
                  setHours(h)
                  setUntil(undefined)
                }}
              >
                {h === 168 ? '7d' : h + 'h'}
              </button>
            ))}
            <Glide />
          </div>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Next window"
            disabled={!until}
            onClick={() =>
              setUntil(
                until && until + hours * hour < Date.now() - 30000
                  ? until + hours * hour
                  : undefined,
              )
            }
          >
            <Icon icon={ArrowRight01Icon} />
          </Button>
          <Tool
            icon={RefreshIcon}
            title="Return to latest data"
            onClick={() => {
              if (until) setUntil(undefined)
              else void report.refetch()
            }}
          />
        </div>
      </div>
      {error || report.error ? (
        <p role="alert">{message(error ?? report.error)}</p>
      ) : !window || !site ? (
        <ReportSkeleton />
      ) : (
        <Report
          key={focus}
          site={site}
          report={window.data}
          start={window.start}
          end={window.end}
          focus={focus}
        />
      )}
    </main>
  )
}

function ReportSkeleton() {
  return (
    <div className="skeleton" role="status" aria-label="Loading analytics">
      <div className="metrics">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="reportCard" />
        ))}
      </div>
      <div className="reportCard tall" />
      <div className="reportGrid">
        <div className="reportCard tall" />
        <div className="reportCard tall" />
      </div>
    </div>
  )
}

function Report({
  site,
  report,
  start,
  end,
  focus,
}: {
  site: GetSiteResponse
  report: GetReportResponse
  start: number
  end: number
  focus?: string
}) {
  const [daily, setDaily] = useState(false)
  const [zone, setZone] = useState(focus ?? '')
  const [hovered, setHovered] = useState<bigint>()
  // Entries stack into one lime total. Visitors bars sit side by side, so they keep a tone per zone.
  // A hovered zone stays lime and the rest turn grey.
  const tone = (id: bigint, i: number) =>
    hovered === undefined
      ? daily
        ? colors[i % colors.length]
        : 'var(--primary)'
      : id === hovered
        ? 'var(--primary)'
        : '#3a3a3e'
  const { zones, timezone } = site
  const filtered = zones.filter((z) => !zone || String(z.id) === zone)
  const { total, aggregateOnly } = report
  const moves = report.flows.reduce((n, f) => n + f.moves, 0)
  const rows = new Map<number, Record<string, number>>()
  for (const b of daily && !aggregateOnly ? report.daily : report.hourly) {
    const at = timestampMs(b.at!)
    const row = rows.get(at) ?? { at }
    row['z' + b.zoneId] = daily ? b.visitors : b.entries
    rows.set(at, row)
  }
  const showDay = (daily && !aggregateOnly) || end - start > 24 * hour
  const label = (t: number) =>
    new Date(t).toLocaleString('en-GB', {
      timeZone: timezone,
      ...(showDay ? { day: 'numeric', month: 'short' } : {}),
      ...(!daily || aggregateOnly ? { hour: '2-digit', minute: '2-digit' } : {}),
    })
  const date = (t?: Timestamp) => (t ? stamp(timestampMs(t), timezone) : '—')
  const name = (id: bigint) => zones.find((z) => z.id === id)?.name ?? 'Zone ' + id
  return (
    <>
      {aggregateOnly && (
        <p className="muted">
          Event privacy · Completed hours only. Counts round down to groups of five. Routes and
          zones with fewer than five distinct participants per hour are hidden.
        </p>
      )}
      <div className="metrics">
        {[
          [
            aggregateOnly ? 'Published hours' : 'Unique visitors',
            aggregateOnly ? String(rows.size) : total?.visitors.toLocaleString(),
          ],
          ['Zone entries', total?.entries.toLocaleString()],
          [
            aggregateOnly ? 'Active zones' : 'Median dwell',
            aggregateOnly ? String(report.zones.length) : dwell(total),
          ],
          ['Zone transitions', moves.toLocaleString()],
        ].map(([title, value]) => (
          <div className="reportCard" key={title}>
            <span className="eyebrow">{title}</span>
            <strong>{value ?? '0'}</strong>
          </div>
        ))}
      </div>
      <section className="reportCard">
        <div className="cardTop">
          <div>
            <h2>
              {daily
                ? aggregateOnly
                  ? 'Hourly unique visitors'
                  : 'Daily unique visitors'
                : 'Hourly footfall'}
            </h2>
            <p>
              {daily
                ? aggregateOnly
                  ? 'Distinct participants per zone and completed hour'
                  : 'Distinct bracelets per zone and local day'
                : 'Visits starting each hour, including repeat entries'}
            </p>
          </div>
          <div className="options">
            <button aria-pressed={!daily} onClick={() => setDaily(false)}>
              Entries
            </button>
            <button aria-pressed={daily} onClick={() => setDaily(true)}>
              Visitors
            </button>
            <Glide />
          </div>
        </div>
        {rows.size ? (
          <div className="chart" onPointerLeave={() => setHovered(undefined)}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={[...rows.values()]} margin={{ left: -15, right: 6, top: 4 }}>
                <CartesianGrid vertical={false} stroke="#2a292d" strokeDasharray="3 5" />
                <XAxis
                  dataKey="at"
                  tickFormatter={label}
                  minTickGap={30}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} />
                <Tooltip
                  labelFormatter={(v) => label(Number(v))}
                  cursor={{ fill: '#ffffff0a' }}
                  contentStyle={{
                    background: '#131217',
                    border: '1px solid #3a3a3e',
                    borderRadius: 8,
                  }}
                />
                {filtered.map((z) => (
                  <Bar
                    key={z.id}
                    dataKey={'z' + z.id}
                    name={z.name}
                    stackId={daily ? undefined : 'entries'}
                    maxBarSize={60}
                    fill={tone(z.id, zones.indexOf(z))}
                    stroke={tone(z.id, zones.indexOf(z))}
                    strokeWidth={1}
                    isAnimationActive={false}
                    onMouseEnter={() => setHovered(z.id)}
                    onMouseLeave={() => setHovered(undefined)}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="noData">No reportable visits in this window.</p>
        )}
        <div className="chartKeys">
          {zones.map((z, i) => (
            <button
              key={z.id}
              aria-pressed={!zone || zone === String(z.id)}
              onClick={() => setZone(zone === String(z.id) ? '' : String(z.id))}
              onPointerEnter={() => setHovered(z.id)}
              onPointerLeave={() => setHovered(undefined)}
              onFocus={() => setHovered(z.id)}
              onBlur={() => setHovered(undefined)}
            >
              <i style={{ background: tone(z.id, i) }} />
              {z.name}
            </button>
          ))}
        </div>
      </section>
      <div className="reportGrid">
        <Flows flows={report.flows} zones={zones} focus={focus} />
        <section className="reportCard">
          <div className="cardTop">
            <div>
              <h2>Zone performance</h2>
              <p>{aggregateOnly ? 'Aggregate entries only' : 'Dwell uses completed visits only'}</p>
            </div>
          </div>
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Zone</th>
                  <th>Entries</th>
                  {!aggregateOnly && (
                    <>
                      <th>Unique</th>
                      <th>Median</th>
                      <th>P90</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {zones.map((z) => {
                  const stat = report.zones.find((s) => s.zoneId === z.id)
                  return (
                    <tr key={z.id} aria-current={String(z.id) === focus || undefined}>
                      <td>
                        <Link
                          to="/live"
                          search={{ zone: String(z.id) }}
                          className="zoneLink"
                          title={'Show ' + z.name + ' on the live map'}
                        >
                          {z.name}
                          <Icon icon={MapsIcon} size={14} />
                        </Link>
                      </td>
                      <td>{stat?.entries.toLocaleString() ?? 0}</td>
                      {!aggregateOnly && (
                        <>
                          <td>{stat?.visitors ?? 0}</td>
                          <td>{dwell(stat)}</td>
                          <td>{dwell(stat, true)}</td>
                        </>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      {!aggregateOnly && (
        <section className="reportCard">
          <div className="cardTop">
            <div>
              <h2>Incident timeline</h2>
              <p>
                {report.moreAlerts
                  ? 'Latest 500 incidents'
                  : 'Capacity alerts active during this window'}
              </p>
            </div>
          </div>
          {report.alerts.length ? (
            <div className="tableWrap timeline">
              <table>
                <thead>
                  <tr>
                    <th>Zone</th>
                    <th>Severity</th>
                    <th>Opened</th>
                    <th>Escalated</th>
                    <th>Peak / capacity</th>
                    <th>Resolved</th>
                    <th>Recording</th>
                  </tr>
                </thead>
                <tbody>
                  {report.alerts.map((a) => (
                    <tr key={a.zoneId + '-' + timestampMs(a.openedAt!)}>
                      <td>{name(a.zoneId)}</td>
                      <td className={a.criticalAt ? 'critical' : 'warning'}>
                        {a.criticalAt ? 'Critical' : 'Warning'}
                      </td>
                      <td>{date(a.openedAt)}</td>
                      <td>{date(a.criticalAt)}</td>
                      <td>
                        {a.peakCount} / {a.capacity}
                      </td>
                      <td>{a.closedAt ? date(a.closedAt) : <b className="warning">Open</b>}</td>
                      <td>
                        <Link
                          to="/replay"
                          search={{ at: timestampMs(a.openedAt!), zone: String(a.zoneId) }}
                          className="text-muted-foreground hover:text-foreground"
                        >
                          Replay →
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="noData">No capacity alerts in this window.</p>
          )}
        </section>
      )}
    </>
  )
}
