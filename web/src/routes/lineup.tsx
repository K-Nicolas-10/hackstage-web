import { createFileRoute } from '@tanstack/react-router'
import { useQuery, useMutation } from '@tanstack/react-query'
import { timestampMs, type Timestamp } from '@bufbuild/protobuf/wkt'
import { useState } from 'react'
import { lineupApi, message, userOptions } from '@/api'
import { Button } from '@/components/ui/button'

export const Route = createFileRoute('/lineup')({ component: Lineup })

const sample = `stage,artist,starts_at,ends_at,spotify_artist_id
Main Stage,Playboi Carti,2026-07-09T23:30,2026-07-10T01:00,699OTQXzgjhIYAHMy9RyPD`
const ms = (t?: Timestamp) => (t ? timestampMs(t) : 0)
const clock = (t?: Timestamp) =>
  new Date(ms(t)).toLocaleString([], {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

function Lineup() {
  const user = useQuery(userOptions)
  const list = useQuery({
    queryKey: ['lineup'],
    queryFn: () => lineupApi.listPerformances({}),
  })
  const [csv, setCsv] = useState('')
  const save = useMutation({
    mutationFn: () => lineupApi.importPerformances({ csv }),
    onSuccess: () => {
      setCsv('')
      return list.refetch()
    },
  })
  const sets = list.data?.performances ?? []
  const stages = [...new Set(sets.map((p) => p.stage))].sort()
  const now = Date.now()
  return (
    <main className="analytics lineup">
      <div className="reportTop">
        <div>
          <h1>Lineup</h1>
          <p>
            {sets.length} sets on {stages.length} stages. Wrapped counts an artist as seen after 15
            minutes at the stage, or half of the set.
          </p>
        </div>
      </div>
      {list.error && <p role="alert">{message(list.error)}</p>}
      {sets.length > 0 && (
        <section className="lineupStages">
          {stages.map((stage) => (
            <div key={stage} className="reportCard">
              <h2>{stage}</h2>
              <ol>
                {sets
                  .filter((p) => p.stage === stage)
                  .map((p) => {
                    const live = ms(p.startsAt) <= now && now < ms(p.endsAt)
                    return (
                      <li key={String(p.id)} aria-current={live || undefined}>
                        <b>{p.artist}</b>
                        <span>
                          {live ? 'On stage now · ' : ''}
                          {clock(p.startsAt)}–
                          {new Date(ms(p.endsAt)).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </li>
                    )
                  })}
              </ol>
            </div>
          ))}
        </section>
      )}
      {!sets.length && list.isSuccess && (
        <p className="noData">No lineup yet. Import the set times below.</p>
      )}
      {user.data?.role === 'admin' && (
        <section className="reportCard lineupImport">
          <h2>Replace the lineup</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!sets.length || confirm(`Replace all ${sets.length} sets?`)) save.mutate()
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
            {save.isSuccess && (
              <p role="status" className="online">
                Imported {save.data.imported} sets
              </p>
            )}
          </form>
        </section>
      )}
    </main>
  )
}
