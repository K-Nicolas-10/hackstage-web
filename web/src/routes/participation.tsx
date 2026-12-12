import { createFileRoute, Link, Navigate } from '@tanstack/react-router'
import { useQuery, useMutation } from '@tanstack/react-query'
import { timestampMs, timestampFromMs } from '@bufbuild/protobuf/wkt'
import { useState } from 'react'
import { privacy, message, siteOptions, userOptions } from '@/api'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Status, ask, notify } from '@/feedback'

export const Route = createFileRoute('/participation')({ component: Participation })
const choices = { off: 'No tracking', crowd: 'Crowd only', wrapped: 'Crowd + Wrapped' }
function Participation() {
  const user = useQuery(userOptions)
  const site = useQuery(siteOptions)
  const enabled = user.data?.role === 'admin' && site.data?.eventMode === true
  const inventory = useQuery({
    queryKey: ['inventory'],
    queryFn: () => privacy.inventory({}),
    enabled,
    refetchInterval: 5000,
    gcTime: 0,
  })
  const [search, setSearch] = useState('')
  const update = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: async () => {
      await inventory.refetch()
      notify('Saved')
    },
    onError: (e) => notify(message(e), 'error'),
  })
  if (user.data?.role !== 'admin' || (site.data && !enabled)) return <Navigate to="/live" />
  const data = inventory.data
  if (!data)
    return (
      <Status
        label="Loading devices…"
        error={inventory.error ?? site.error}
        retry={() => void inventory.refetch()}
      />
    )
  const end = data.endsAt ? new Date(timestampMs(data.endsAt)) : undefined
  const closed = data.retired || (!!end && end.getTime() <= Date.now())
  const devices = data.devices.filter((d) => String(d.id).includes(search.trim()))
  return (
    <main className="analytics participation">
      <div className="reportTop">
        <div>
          <Link to="/setup" className="underline underline-offset-4">
            ← Site setup
          </Link>
          <h1>Bracelet handout</h1>
          <p>First contact confirms the device. Only the attendee can choose to participate.</p>
        </div>
        <span className="badge online">Event mode</span>
      </div>
      <section className="reportCard">
        <h2>Automatic retirement</h2>
        {end ? (
          <p>
            {closed ? 'Tracking ended' : 'Keys expire'} · {end.toLocaleString()} (your local time)
          </p>
        ) : (
          <form
            className="schedule"
            onSubmit={async (e) => {
              e.preventDefault()
              const date = new Date(String(new FormData(e.currentTarget).get('end')))
              if (
                await ask({
                  title: 'Schedule permanent retirement?',
                  body:
                    'All bracelet keys retire on ' +
                    date.toLocaleString() +
                    '. You cannot change this time later.',
                  action: 'Schedule retirement',
                  danger: true,
                })
              )
                update.mutate(() =>
                  privacy.setEventEnd({ endsAt: timestampFromMs(date.getTime()), confirmed: true }),
                )
            }}
          >
            <label>
              Event end in your local time
              <Input type="datetime-local" name="end" required />
            </label>
            <Button disabled={update.isPending}>Schedule retirement</Button>
          </form>
        )}
        <p className="muted">
          Set the end time before collecting opt-ins. All bracelet keys expire at the end of the
          event. Wrapped totals expire 24 hours later.
        </p>
      </section>
      <section className="reportCard">
        <div className="cardTop">
          <div>
            <h2>Participation · {data.devices.length} devices</h2>
            <p>
              Offer the same access for every choice. Confirm the bracelet number and ask before
              enabling tracking.
            </p>
          </div>
          <Input
            className="max-w-48"
            aria-label="Find device"
            placeholder="Bracelet number"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <p className="muted">
          Crowd only contributes to grouped counts. Wrapped also saves minutes per zone. Switching
          away from Wrapped removes those totals.
        </p>
        {devices.length ? (
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Bracelet</th>
                  <th>First contact</th>
                  <th>Participant choice</th>
                  <th>Wrapped code</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => (
                  <tr key={d.id}>
                    <td>#{String(d.id)}</td>
                    <td>{d.retired ? 'Retired' : d.detected ? 'Detected' : 'Waiting'}</td>
                    <td>
                      {closed || d.retired ? (
                        'Inactive'
                      ) : (
                        <div className="options">
                          {d.participation === 'pending' && <span>Pending</span>}
                          {(Object.keys(choices) as (keyof typeof choices)[]).map((option) => (
                            <button
                              key={option}
                              disabled={
                                update.isPending ||
                                d.participation === option ||
                                (!end && option !== 'off')
                              }
                              aria-pressed={d.participation === option}
                              onClick={async () => {
                                if (
                                  option !== 'off' &&
                                  !(await ask({
                                    title: 'Record “' + choices[option] + '”?',
                                    body:
                                      'Confirm that the attendee with bracelet #' +
                                      d.id +
                                      ' chose this option explicitly.',
                                    action: 'Attendee confirmed',
                                  }))
                                )
                                  return
                                update.mutate(() =>
                                  privacy.setParticipation({
                                    id: d.id,
                                    participation: option,
                                    confirmed: option !== 'off',
                                  }),
                                )
                              }}
                            >
                              {choices[option]}
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                    <td>
                      {d.participation === 'wrapped' && d.claimCode ? (
                        <a
                          className="underline underline-offset-4"
                          href={`/wrapped/${d.claimCode}`}
                          target="_blank"
                        >
                          {d.claimCode}
                        </a>
                      ) : (
                        '–'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="noData">
            {search
              ? 'No matching bracelet.'
              : 'Provision keys before handout. Recognized devices appear as detected after the first gateway report.'}
          </p>
        )}
      </section>
    </main>
  )
}
