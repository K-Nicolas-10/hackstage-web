import { createFileRoute } from '@tanstack/react-router'
import { useQuery, useMutation } from '@tanstack/react-query'
import { timestampMs, type Timestamp } from '@bufbuild/protobuf/wkt'
import { useEffect, useState } from 'react'
import { Upload04Icon } from '@hugeicons/core-free-icons'
import { lineupApi, message, siteOptions, userOptions } from '@/api'
import { Button } from '@/components/ui/button'
import { Icon } from '@/common'
import { Status, ask, notify } from '@/feedback'

export const Route = createFileRoute('/lineup')({ component: Lineup })

const sample = `stage,artist,starts_at,ends_at,spotify_artist_id
Main Stage,Playboi Carti,2026-07-09T23:30,2026-07-10T01:00,699OTQXzgjhIYAHMy9RyPD`
const ms = (t?: Timestamp) => (t ? timestampMs(t) : 0)

function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  return now
}

function Lineup() {
  const user = useQuery(userOptions)
  const site = useQuery(siteOptions)
  const list = useQuery({
    queryKey: ['lineup'],
    queryFn: ({ signal }) => lineupApi.listPerformances({}, { signal }),
  })
  const [csv, setCsv] = useState('')
  const save = useMutation({
    mutationFn: () => lineupApi.importPerformances({ csv }),
    onSuccess: async (result) => {
      setCsv('')
      await list.refetch()
      notify('Imported ' + result.imported + ' sets')
    },
  })
  const now = useNow()
  if (!list.data)
    return <Status label="Loading lineup…" error={list.error} retry={() => void list.refetch()} />
  const sets = list.data.performances
  const stages = [...new Set(sets.map((p) => p.stage))].sort()
  const timeZone = site.data?.timezone
  const days = new Set(
    sets.map((p) => new Date(ms(p.startsAt)).toLocaleDateString('en-GB', { timeZone })),
  )
  const time = (t?: Timestamp) =>
    new Date(ms(t)).toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' })
  const day = (t?: Timestamp) =>
    days.size > 1
      ? new Date(ms(t)).toLocaleDateString('en-GB', { timeZone, weekday: 'short' }) + ' '
      : ''
  const playing = sets.filter((p) => ms(p.startsAt) <= now && now < ms(p.endsAt)).length
  const admin = user.data?.role === 'admin'
  return (
    <main className="analytics lineup">
      <div className="reportTop">
        <div>
          <h1>Lineup</h1>
          <p>
            {sets.length} sets on {stages.length} stages
            {playing ? ' · ' + playing + ' playing now' : ''}
            {timeZone ? ' · ' + timeZone : ''}
          </p>
        </div>
      </div>
      {sets.length > 0 ? (
        <section className="lineupStages">
          {stages.map((stage) => {
            const stageSets = sets.filter((p) => p.stage === stage)
            const upcoming = stageSets.find((p) => ms(p.startsAt) > now)
            return (
              <div key={stage} className="reportCard">
                <div className="cardTop">
                  <h2>{stage}</h2>
                  <span className="muted">{stageSets.length} sets</span>
                </div>
                <ol>
                  {stageSets.map((p) => {
                    const start = ms(p.startsAt)
                    const end = ms(p.endsAt)
                    const live = start <= now && now < end
                    const past = end <= now
                    return (
                      <li
                        key={String(p.id)}
                        aria-current={live || undefined}
                        data-past={past || undefined}
                      >
                        <div>
                          <b>{p.artist}</b>
                          {live && <span className="badge online">Live</span>}
                          {p === upcoming && <span className="nextSet">Next</span>}
                        </div>
                        <span>
                          {day(p.startsAt)}
                          {time(p.startsAt)}–{time(p.endsAt)}
                        </span>
                        {live && (
                          <div
                            className="setProgress"
                            role="progressbar"
                            aria-label={p.artist + ' set progress'}
                            aria-valuenow={Math.round(((now - start) * 100) / (end - start))}
                          >
                            <i style={{ width: ((now - start) * 100) / (end - start) + '%' }} />
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ol>
              </div>
            )
          })}
        </section>
      ) : (
        <section className="reportCard noData">
          <h2>No lineup yet</h2>
          <p>
            {admin
              ? 'Import the set times below. Live forecasts and Wrapped use them.'
              : 'An admin can import the set times.'}
          </p>
        </section>
      )}
      <p className="muted lineupNote">
        Wrapped counts an artist as seen after 15 minutes at the stage, or half of the set.
      </p>
      {admin && (
        <details className="reportCard lineupImport" open={!sets.length}>
          <summary>
            <h2>{sets.length ? 'Replace the lineup' : 'Import the lineup'}</h2>
            <span className="muted">CSV</span>
          </summary>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (
                !sets.length ||
                (await ask({
                  title: `Replace all ${sets.length} sets?`,
                  body: 'The import replaces the current lineup on every stage.',
                  action: 'Replace lineup',
                  danger: true,
                }))
              )
                save.mutate()
            }}
          >
            <label htmlFor="lineup-csv">CSV with stage, artist, start and end</label>
            <textarea
              id="lineup-csv"
              aria-describedby="lineup-format"
              rows={8}
              value={csv}
              placeholder={sample}
              onChange={(e) => setCsv(e.target.value)}
            />
            <p id="lineup-format" className="muted">
              Stage names must match the zones in site setup. Times without an offset use the
              festival's time zone. An optional spotify_artist_id column adds a player to each
              attendee's top three.
            </p>
            <div className="lineupActions">
              <label className="lineupFile">
                <Icon icon={Upload04Icon} size={16} />
                Load a .csv file
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={async (e) => setCsv((await e.target.files?.[0]?.text()) ?? csv)}
                />
              </label>
              <Button disabled={!csv.trim() || save.isPending}>
                {save.isPending ? 'Importing…' : 'Import lineup'}
              </Button>
            </div>
            {save.error && <p role="alert">{message(save.error)}</p>}
          </form>
        </details>
      )}
    </main>
  )
}
