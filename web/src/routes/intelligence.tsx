import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { siteOptions } from '@/api'
import { Leaderboard, useStandings } from '@/leaderboard'
import {
  CartesianGrid,
  ComposedChart,
  Area,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Button } from '@/components/ui/button'
import {
  sets,
  count,
  event,
  method,
  migration,
  retention,
  headline,
  takeaway,
  type SetReport,
} from '@/intelligence/night'
import { download } from '@/intelligence/export'

export const Route = createFileRoute('/intelligence')({ component: Intelligence })
const metrics = {
  score: 'Engagement',
  energy: 'Energy',
  attendance: 'Attendance',
  held: 'Retention',
}
type Metric = keyof typeof metrics

/** Tonight ranks the sets of the running festival from live and recorded crowd counts. */
function Tonight() {
  const site = useQuery(siteOptions)
  const navigate = useNavigate()
  const { standings, loading, error } = useStandings(site.data?.zones ?? [])
  return (
    <section className="reportCard tonight">
      <div className="cardTop">
        <div>
          <h2>Tonight, live</h2>
          <p>Every set so far, ranked by average tracked crowd. Live sets update every second.</p>
        </div>
      </div>
      {standings.length ? (
        <Leaderboard
          standings={standings}
          limit={8}
          columns={2}
          onSelect={(s) => void navigate({ to: '/live', search: { zone: String(s.set.zoneId) } })}
        />
      ) : (
        <p className="noData">
          {error
            ? 'Lineup unavailable.'
            : loading
              ? 'Loading tonight…'
              : 'No sets have started yet.'}
        </p>
      )}
    </section>
  )
}

function Intelligence() {
  const [selected, select] = useState(sets[0])
  const [metric, sort] = useState<Metric>('score')
  const ranked = [...sets].sort((a, b) => b[metric] - a[metric])
  return (
    <main className="analytics intelligence">
      <div className="reportTop">
        <div>
          {import.meta.env.MODE === 'energy' ? (
            <a href="/live">← Crowd energy</a>
          ) : (
            <Link to="/analytics">← Analytics</Link>
          )}
          <h1>Organizer intelligence</h1>
          <p>{event}</p>
        </div>
        <div className="reportActions">
          <Button variant="outline" onClick={() => download('csv')}>
            Rankings CSV
          </Button>
          <Button onClick={() => download('html')}>Download full report ↓</Button>
        </div>
      </div>
      {import.meta.env.MODE !== 'energy' && <Tonight />}
      <section className="reportCard nightLead">
        <div>
          <span className="eyebrow">Night in review</span>
          <h2>{headline}</h2>
          <p>{takeaway}</p>
        </div>
        <div className="nightScore">
          <strong>{sets[0].score}</strong> / 100<span>Top engagement</span>
        </div>
      </section>
      <div className="nightGrid">
        <section className="reportCard">
          <div className="cardTop">
            <h2>Artist rankings</h2>
            <select
              aria-label="Rank artists by"
              value={metric}
              onChange={(e) => sort(e.target.value as Metric)}
            >
              {Object.entries(metrics).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="nightList">
            {ranked.map((s, i) => (
              <button key={s.artist} aria-pressed={selected === s} onClick={() => select(s)}>
                <span>{i + 1}</span>
                <div>
                  <b>{s.artist}</b>
                  <small>
                    {metric === 'attendance'
                      ? s.energy + ' avg energy'
                      : metric === 'energy'
                        ? count(s.attendance) + ' avg crowd'
                        : s.stage}
                  </small>
                </div>
                <i>
                  <i style={{ width: (100 * s[metric]) / ranked[0][metric] + '%' }} />
                </i>
                <strong>
                  {count(s[metric])}
                  {metric === 'held' ? '%' : ''}
                </strong>
              </button>
            ))}
          </div>
          <p className="muted">{method}</p>
        </section>
        <section className="reportCard">
          <div className="cardTop">
            <div>
              <h2>{selected.artist}</h2>
              <p>
                {selected.stage} · {selected.time}
              </p>
            </div>
            <b className="nightBadge">#{sets.indexOf(selected) + 1} engagement</b>
          </div>
          <div className="nightStats">
            {[
              [selected.held + '%', 'Retained'],
              [selected.energy, 'Avg energy'],
              [count(selected.attendance), 'Avg crowd'],
              [count(selected.peak), 'Peak crowd'],
            ].map(([value, label]) => (
              <div key={label}>
                <strong>{value}</strong>
                <small>{label}</small>
              </div>
            ))}
          </div>
          <Timeline set={selected} />
        </section>
      </div>
      <Movement set={selected} />
      <p className="muted">
        The full report includes all six performances, ten-minute samples and stage destinations.
        Open the downloaded HTML file to print or save as PDF.
      </p>
    </main>
  )
}

function Timeline({ set }: { set: SetReport }) {
  return (
    <>
      <div className="nightLegend">
        <span>Opening crowd retained</span>
        <span>Energy / 100</span>
        <span>Attendance / capacity</span>
      </div>
      <div className="nightChart">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={set.timeline} margin={{ top: 8, right: 18, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="#2a292d" strokeDasharray="4 5" />
            <XAxis
              dataKey="minute"
              tickFormatter={(n) => n + 'm'}
              tickLine={false}
              axisLine={false}
              tick={{ fill: '#8a8c92', fontSize: 11 }}
            />
            <YAxis
              width={32}
              domain={[0, 100]}
              ticks={[0, 25, 50, 75, 100]}
              tickLine={false}
              axisLine={false}
              tick={{ fill: '#8a8c92', fontSize: 11 }}
            />
            <Tooltip
              content={({ active, payload }) => {
                const t = payload?.[0]?.payload as SetReport['timeline'][number] | undefined
                return active && t ? (
                  <div className="nightTip">
                    <b>
                      {t.minute} min · {count(t.people)} people
                    </b>
                    <p>
                      {t.retained}% retained · {t.energy} energy
                    </p>
                    <p>
                      {t.occupancy}% of {count(set.capacity)} capacity
                    </p>
                  </div>
                ) : null
              }}
            />
            <Area
              dataKey="retained"
              stroke="#bcfa55"
              fill="#bcfa55"
              fillOpacity={0.08}
              strokeWidth={2.5}
              isAnimationActive={false}
            />
            <Line
              dataKey="energy"
              stroke="#8a8c92"
              strokeWidth={2.5}
              dot={{ r: 3 }}
              isAnimationActive={false}
            />
            <Line
              dataKey="occupancy"
              stroke="#56575c"
              strokeWidth={2.5}
              strokeDasharray="6 4"
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="muted">{retention}</p>
    </>
  )
}

function Movement({ set }: { set: SetReport }) {
  const routes = [...set.routes, ['No other stage recorded', set.closing - set.moved] as const]
  return (
    <section className="reportCard nightMovement">
      <div>
        <span className="eyebrow">After {set.artist}</span>
        <h2>
          {count(set.moved)} of {count(set.closing)} moved to another stage
        </h2>
        <p className="muted">{migration}</p>
      </div>
      <div>
        {routes.map(([name, n]) => (
          <div key={name}>
            <span>{name}</span>
            <i>
              <i style={{ width: (100 * n) / set.closing + '%' }} />
            </i>
            <b>{count(n)}</b>
            <span>{Math.round((100 * n) / set.closing)}%</span>
          </div>
        ))}
      </div>
    </section>
  )
}
