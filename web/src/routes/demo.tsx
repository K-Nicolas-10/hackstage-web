import { createFileRoute, Link, Navigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { demoApi, message, siteOptions, userOptions } from '@/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Status, ask, notify } from '@/feedback'

export const Route = createFileRoute('/demo')({ component: Demo })
function Demo() {
  const user = useQuery(userOptions)
  const site = useQuery(siteOptions)
  const client = useQueryClient()
  const admin = user.data?.role === 'admin'
  const settings = useQuery({
    queryKey: ['demo'],
    queryFn: async () => (await demoApi.getDemoSettings({})).settings!,
    enabled: admin,
  })
  const [bracelets, setBracelets] = useState('60')
  const [token, setToken] = useState<{ id: string; token: string }>()
  const change = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: async () => {
      await Promise.all([
        settings.refetch(),
        client.invalidateQueries({ queryKey: ['site'] }),
        client.invalidateQueries({ queryKey: ['lineup'] }),
      ])
    },
    onError: (e) => notify(message(e), 'error'),
  })
  if (user.data && !admin) return <Navigate to="/live" />
  const data = settings.data
  if (!data)
    return (
      <Status
        label="Loading demo settings…"
        error={settings.error}
        retry={() => void settings.refetch()}
      />
    )
  return (
    <main className="analytics participation">
      <div className="reportTop">
        <div>
          <Link to="/setup" className="text-primary">
            ← Site setup
          </Link>
          <h1>Demo settings</h1>
          <p>For benches and pitches. Turn everything off before a real event.</p>
        </div>
        <span className="badge online">{site.data?.eventMode ? 'Event mode' : 'Demo mode'}</span>
      </div>
      <section className="reportCard">
        <div className="cardTop">
          <div>
            <h2>Show individual bracelets</h2>
            <p>
              Draws each bracelet on the live map and shows exact counts instead of groups of five.
              Only bracelets with Crowd or Wrapped consent appear.
            </p>
          </div>
          <Switch
            aria-label="Show individual bracelets"
            checked={data.individuals}
            disabled={change.isPending}
            onCheckedChange={(enabled) => change.mutate(() => demoApi.setIndividuals({ enabled }))}
          />
        </div>
      </section>
      <section className="reportCard">
        <div className="cardTop">
          <div>
            <h2>Simulated crowd</h2>
            <p>
              Walks virtual bracelets between zones through one virtual gateway per zone. Crowds
              follow the lineup. Turning it off deletes the virtual devices.
              {site.data?.eventMode && ' Schedule the event end under Bracelet handout first.'}
            </p>
            <p className="muted">
              {data.simulation ? `Running with ${data.simulatedBracelets} bracelets.` : 'Off.'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Input
              className="w-20"
              aria-label="Simulated bracelets"
              type="number"
              min={1}
              max={256}
              value={bracelets}
              disabled={data.simulation || change.isPending}
              onChange={(e) => setBracelets(e.target.value)}
            />
            <Switch
              aria-label="Simulated crowd"
              checked={data.simulation}
              disabled={change.isPending}
              onCheckedChange={(enabled) =>
                change.mutate(() =>
                  demoApi.setSimulation({ enabled, bracelets: Number(bracelets) || 0 }),
                )
              }
            />
          </div>
        </div>
      </section>
      <section className="reportCard">
        <div className="cardTop">
          <div>
            <h2>Seed Beach, Please!</h2>
            <p>
              Loads the festival map, eight zones, the lineup starting around now, and places one
              gateway at the main stage. It keeps your existing gateway and its token. Other zones
              and their history are deleted.
            </p>
          </div>
          <Button
            disabled={change.isPending}
            onClick={async () => {
              if (
                !(await ask({
                  title: 'Replace the site with Beach, Please!?',
                  body: 'This replaces the map, zones and lineup. Zones not in the demo are deleted.',
                  action: 'Seed Beach, Please!',
                  danger: true,
                }))
              )
                return
              change.mutate(async () => {
                const r = await demoApi.seedBeachPlease({})
                if (r.gatewayToken) setToken({ id: r.gatewayId, token: r.gatewayToken })
                notify(
                  `Seeded ${r.zones} zones and ${r.performances} sets. Gateway ${r.gatewayId} is at the main stage.`,
                )
              })
            }}
          >
            Seed
          </Button>
        </div>
        {token && (
          <p>
            New gateway <strong>{token.id}</strong> token, shown once: <code>{token.token}</code>
          </p>
        )}
      </section>
    </main>
  )
}
