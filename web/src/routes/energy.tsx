import { createFileRoute, Navigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { timestampMs } from '@bufbuild/protobuf/wkt'
import { privacy, message, siteOptions, userOptions } from '@/api'

// Test tab: shows each Wrapped bracelet's most energetic 30 minutes before the real Wrapped view exists.
export const Route = createFileRoute('/energy')({ component: Energy })

function Energy() {
  const user = useQuery(userOptions)
  const site = useQuery(siteOptions)
  const enabled = user.data?.role === 'admin' && site.data?.eventMode === true
  const inventory = useQuery({
    queryKey: ['inventory'],
    queryFn: () => privacy.inventory({}),
    enabled,
    refetchInterval: 30000,
  })
  if (user.data?.role !== 'admin' || (site.data && !enabled)) return <Navigate to="/live" />
  if (!inventory.data)
    return (
      <div className="center">
        {inventory.error || site.error
          ? message(inventory.error ?? site.error)
          : 'Loading devices…'}
      </div>
    )
  const wrapped = inventory.data.devices.filter((d) => d.participation === 'wrapped')
  return (
    <main className="analytics">
      <div className="reportTop">
        <div>
          <h1>Energy peak (test)</h1>
          <p>
            The most energetic 30 minutes of each Wrapped bracelet. The mean covers the minutes it
            spent in a zone, recorded once a minute.
          </p>
        </div>
      </div>
      <section className="reportCard">
        {wrapped.length === 0 ? (
          <p>No bracelet has chosen Crowd + Wrapped yet.</p>
        ) : (
          <table className="w-full text-left">
            <thead>
              <tr>
                <th>Bracelet</th>
                <th>Peak</th>
                <th>Zone</th>
                <th>Mean energy</th>
                <th>Recorded</th>
              </tr>
            </thead>
            <tbody>
              {wrapped.map((d) => (
                <Peak key={String(d.id)} id={d.id} />
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  )
}

function Peak({ id }: { id: bigint }) {
  const peak = useQuery({
    queryKey: ['peakEnergy', String(id)],
    queryFn: () => privacy.peakEnergy({ id }),
    refetchInterval: 30000,
  })
  const time = (t: Parameters<typeof timestampMs>[0]) =>
    new Date(timestampMs(t)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const p = peak.data
  return (
    <tr>
      <td>#{String(id)}</td>
      {peak.error ? (
        <td colSpan={4}>{message(peak.error)}</td>
      ) : !p ? (
        <td colSpan={4}>Loading…</td>
      ) : !p.startsAt || !p.endsAt ? (
        <td colSpan={4}>No energy recorded yet</td>
      ) : (
        <>
          <td>
            {time(p.startsAt)}–{time(p.endsAt)}
          </td>
          <td>{p.zone}</td>
          <td>
            <meter
              min={0}
              max={100}
              value={p.energy}
              aria-label={`Mean energy ${p.energy} of 100`}
            />{' '}
            {p.energy}
          </td>
          <td>{p.minutes} min</td>
        </>
      )}
    </tr>
  )
}
