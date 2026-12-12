import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { timestampMs, type Timestamp } from '@bufbuild/protobuf/wkt'
import { Brand } from '@/common'
import { wrappedApi, message } from '@/api'

export const Route = createFileRoute('/wrapped/$code')({ component: Wrapped })

const clock = (t?: Timestamp) =>
  t ? new Date(timestampMs(t)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''
function duration(minutes: number) {
  const h = Math.floor(minutes / 60)
  return h ? `${h} h ${minutes % 60} min` : `${minutes} min`
}

function Wrapped() {
  const { code } = Route.useParams()
  const recap = useQuery({
    queryKey: ['wrapped', code],
    queryFn: () => wrappedApi.getWrapped({ claimCode: code }),
    retry: false,
  })
  const d = recap.data
  if (!d)
    return (
      <main className="wrapped wrappedEmpty">
        <Brand />
        <p>{recap.error ? message(recap.error) : 'Loading your festival…'}</p>
      </main>
    )
  const stage = d.zones.find((z) => z.kind === 'stage')
  const poster = [...d.sets].sort((a, b) => b.minutes - a.minutes)
  const longest = poster[0]
  const most = Math.max(1, ...poster.map((s) => s.minutes))
  const widest = Math.max(1, ...d.zones.map((z) => z.minutes))
  return (
    <main className="wrapped">
      <div className="wrappedTop">
        <Brand />
        <span>{d.festival}</span>
      </div>
      <section className="wrappedHero">
        <h1>{duration(d.totalMinutes)} at the festival</h1>
        <p>
          {d.sets.length === 1 ? 'One set' : `${d.sets.length} sets`} seen
          {stage ? `, and ${stage.name} was your stage.` : '.'} Your bracelet logged every minute.
        </p>
      </section>
      <section className="wrappedPoster" aria-labelledby="poster-title">
        <h2 id="poster-title">Your lineup</h2>
        {poster.length ? (
          <ol>
            {poster.map((s) => (
              <li
                key={s.artist + s.stage + clock(s.startsAt)}
                style={{ '--weight': s.minutes / most } as React.CSSProperties}
              >
                <strong>{s.artist}</strong>
                <span>
                  {s.stage} · {clock(s.startsAt)}–{clock(s.endsAt)} · you stayed {s.minutes} min
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p>A set counts once you stay 15 minutes, or half of it. Head to a stage.</p>
        )}
      </section>
      <section className="wrappedFacts" aria-label="Highlights">
        <div>
          <h2>Top stage</h2>
          <strong>{stage?.name ?? 'None yet'}</strong>
          <p>{stage ? duration(stage.minutes) + ' in front of it' : 'No stage time yet'}</p>
        </div>
        <div>
          <h2>Longest set</h2>
          <strong>{longest?.artist ?? 'None yet'}</strong>
          <p>{longest ? `${longest.minutes} min at ${longest.stage}` : 'Stay for a full set'}</p>
        </div>
      </section>
      <section className="wrappedZones" aria-labelledby="zones-title">
        <h2 id="zones-title">Where the time went</h2>
        <ul>
          {d.zones.map((z) => (
            <li key={z.name}>
              <span>{z.name}</span>
              <b>{duration(z.minutes)}</b>
              <i style={{ width: `${(z.minutes / widest) * 100}%` }} />
            </li>
          ))}
        </ul>
      </section>
      <section className="wrappedShare" aria-labelledby="share-title">
        <img src={`/qr/${code}`} alt="QR code that opens this recap" width="148" height="148" />
        <div>
          <h2 id="share-title">Take it with you</h2>
          <p>Scan to open this recap on your phone. Bracelet code {code}.</p>
        </div>
      </section>
    </main>
  )
}
