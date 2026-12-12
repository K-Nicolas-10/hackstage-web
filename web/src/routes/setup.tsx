import { createFileRoute, Link } from '@tanstack/react-router'
import { useQuery, useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import {
  Upload04Icon,
  Undo03Icon,
  Add01Icon,
  ArrowRight01Icon,
  Tick02Icon,
  Copy01Icon,
  MusicNote03Icon,
  TestTube01Icon,
  UserMultipleIcon,
} from '@hugeicons/core-free-icons'
import { lineupApi, siteApi, siteOptions, message, query } from '@/api'
import { Icon } from '@/common'
import { Status, ask, notify } from '@/feedback'
import { VenueMap, type XY } from '@/map'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { GetSiteResponse } from '@/gen/hackstage/v1/site_pb'

export const Route = createFileRoute('/setup')({ component: Setup })
function Setup() {
  const { data, error, refetch } = useQuery(siteOptions)
  return data ? (
    <Editor site={data} />
  ) : (
    <Status label="Loading site…" error={error} retry={() => void refetch()} />
  )
}

type Mode = 'Map' | 'Zones' | 'Gateways'
const count = (n: number, noun: string) => (n ? n + ' ' + noun + (n === 1 ? '' : 's') : 'None')
const timezones = Intl.supportedValuesOf('timeZone')
function Editor({ site }: { site: GetSiteResponse }) {
  const [mode, setMode] = useState<Mode>('Map')
  const [id, setId] = useState<bigint | string>()
  const [points, setPoints] = useState<XY[]>([])
  const [token, setToken] = useState('')
  const [drawing, setDrawing] = useState(false)
  const lineup = useQuery({
    queryKey: ['lineup'],
    queryFn: ({ signal }) => lineupApi.listPerformances({}, { signal }),
  })
  const steps = [
    {
      mode: 'Map',
      done: site.width > 0,
      detail: site.width ? Number(site.metresPerPx.toPrecision(3)) + ' m/px' : 'Upload',
    },
    { mode: 'Zones', done: site.zones.length > 0, detail: count(site.zones.length, 'zone') },
    {
      mode: 'Gateways',
      done: site.gateways.length > 0,
      detail: count(site.gateways.length, 'gateway'),
    },
  ] as const
  const zone = site.zones.find((z) => z.id === id)
  const gateway = site.gateways.find((g) => g.id === id)
  const isZone = mode === 'Zones'
  const isMap = mode === 'Map'
  const write = useMutation({
    mutationFn: (action: () => Promise<{ token?: string } | void>) => action(),
    onSuccess: async (result) => {
      await query.invalidateQueries({ queryKey: ['site'] })
      reset(mode)
      setToken(result?.token ?? '')
      notify('Changes saved')
    },
  })
  function reset(next: Mode, key?: string | bigint) {
    setMode(next)
    setId(key)
    setPoints([])
    setDrawing(false)
    setToken('')
    write.reset()
  }
  function select(key?: string | bigint) {
    if (write.isPending || token) return
    if (key === undefined) {
      if (!isMap) reset(mode)
      return
    }
    reset(typeof key === 'string' ? 'Gateways' : 'Zones', key)
  }
  function pick(p: XY) {
    setPoints((old) =>
      isMap ? (old.length === 2 ? [p] : [...old, p]) : isZone ? [...old, p] : [p],
    )
  }
  function save(data: FormData) {
    const get = (name: string) => String(data.get(name) ?? '')
    const name = get('name')
    if (isMap) {
      const metresPerPx =
        points.length === 2
          ? (Number(get('distance')) * site.metresPerPx) /
            Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)
          : site.metresPerPx
      write.mutate(async () => {
        await siteApi.updateSite({ name, timezone: get('timezone'), metresPerPx })
      })
    } else if (isZone) {
      write.mutate(async () => {
        await siteApi.saveZone({
          zone: {
            id: zone?.id,
            name,
            kind: get('kind'),
            color: get('color'),
            capacity: get('capacity') ? Number(get('capacity')) : undefined,
            polygon: drawing ? points : zone?.polygon,
          },
        })
      })
    } else {
      write.mutate(() =>
        siteApi.saveGateway({
          create: !gateway,
          gateway: {
            id: name,
            position: points[0] ?? gateway?.position,
            rssi1m: Number(get('rssi')),
            pathLossN: Number(get('loss')),
            zoneId: get('zone') ? BigInt(get('zone')) : undefined,
          },
        }),
      )
    }
  }
  async function remove() {
    const name = zone?.name ?? gateway?.id
    const confirmed = await ask({
      title: 'Delete ' + name + '?',
      body: zone
        ? 'This also deletes the visit history of the zone.'
        : 'This also deletes the sightings of the gateway.',
      action: 'Delete',
      danger: true,
    })
    if (!confirmed) return
    if (zone)
      write.mutate(async () => {
        await siteApi.deleteZone({ id: zone.id })
      })
    else if (gateway)
      write.mutate(async () => {
        await siteApi.deleteGateway({ id: gateway.id })
      })
  }
  function upload(file: File) {
    write.mutate(async () => {
      const response = await fetch('/map/image', { method: 'PUT', body: file })
      if (!response.ok) throw new Error(await response.text())
    })
  }
  const position = points[0] ?? gateway?.position
  const disabled = isMap ? points.length === 1 : isZone ? drawing && points.length < 3 : !position
  return (
    <main className="workspace setup">
      <aside>
        <h1>Site setup</h1>
        <fieldset disabled={write.isPending || !!token}>
          <Tabs value={mode} onValueChange={(v) => reset(v as Mode)}>
            <TabsList className="setupSteps">
              {steps.map((step, i) => (
                <TabsTrigger key={step.mode} value={step.mode}>
                  <i data-done={step.done || undefined}>
                    {step.done ? <Icon icon={Tick02Icon} size={13} /> : i + 1}
                  </i>
                  {step.mode}
                  <small>{step.detail}</small>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </fieldset>
        {token ? (
          <div className="token">
            <h2>Gateway token</h2>
            <p>Save this token now. It appears only once.</p>
            <code>{token}</code>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                onClick={() =>
                  navigator.clipboard.writeText(token).then(
                    () => notify('Token copied'),
                    () => notify('Copy failed. Select the token instead.', 'error'),
                  )
                }
              >
                <Icon icon={Copy01Icon} />
                Copy
              </Button>
              <Button className="flex-1" onClick={() => setToken('')}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <fieldset disabled={write.isPending}>
            {!isMap && id === undefined ? (
              <>
                <Button
                  className="w-full my-4"
                  disabled={!site.width}
                  onClick={() => {
                    reset(mode, isZone ? 0n : '')
                    setDrawing(true)
                  }}
                >
                  <Icon icon={Add01Icon} />
                  Add {isZone ? 'zone' : 'gateway'}
                </Button>
                {!site.width && <p className="muted">Upload a map first.</p>}
                {isZone
                  ? site.zones.map((z) => (
                      <button className="row setupRow" key={z.id} onClick={() => select(z.id)}>
                        <i style={{ background: z.color }} />
                        <span>
                          {z.name}
                          <small>
                            {z.kind} · {z.capacity ? 'capacity ' + z.capacity : 'no capacity'}
                          </small>
                        </span>
                        <Icon icon={ArrowRight01Icon} />
                      </button>
                    ))
                  : site.gateways.map((g) => (
                      <button className="row setupRow" key={g.id} onClick={() => select(g.id)}>
                        <span>
                          {g.id}
                          <small>
                            {site.zones.find((z) => z.id === g.zoneId)?.name ?? 'No fallback zone'}
                          </small>
                        </span>
                        <Icon icon={ArrowRight01Icon} />
                      </button>
                    ))}
                {!(isZone ? site.zones : site.gateways).length && site.width > 0 && (
                  <p className="muted">
                    {isZone
                      ? 'Draw zones around stages, bars and entrances. Counts and capacity alerts use them.'
                      : 'Place each gateway where it hangs. Coverage rings show its expected range.'}
                  </p>
                )}
              </>
            ) : (
              <form
                key={mode + String(id)}
                onSubmit={(e) => {
                  e.preventDefault()
                  save(new FormData(e.currentTarget))
                }}
              >
                {isMap ? (
                  <>
                    <label>
                      Festival name
                      <Input required name="name" defaultValue={site.name} />
                    </label>
                    <label>
                      Time zone
                      <Input
                        required
                        name="timezone"
                        list="timezones"
                        autoComplete="off"
                        defaultValue={site.timezone}
                      />
                      <datalist id="timezones">
                        {timezones.map((z) => (
                          <option key={z} value={z} />
                        ))}
                      </datalist>
                    </label>
                    <label className="upload">
                      <Icon icon={Upload04Icon} />
                      {site.width ? 'Replace map' : 'Upload map'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/svg+xml"
                        onChange={async (e) => {
                          const f = e.target.files?.[0]
                          e.target.value = ''
                          if (
                            f &&
                            (!site.width ||
                              (await ask({
                                title: 'Replace the map?',
                                body: 'Existing coordinates stay in metres. Check the scale afterwards.',
                                action: 'Replace map',
                              })))
                          )
                            upload(f)
                        }}
                      />
                    </label>
                    <p className="muted">
                      {site.width ? site.width + ' × ' + site.height + ' px · ' : ''}PNG, JPEG or
                      SVG · 20 MB max
                    </p>
                    {site.width > 0 && (
                      <>
                        <h2>Map scale</h2>
                        <p>{Number(site.metresPerPx.toPrecision(5))} m / pixel</p>
                        <p className="muted">
                          Pick two points on the map. Enter their real distance. Check a second pair
                          for distortion.
                        </p>
                        <p className="setupHint" aria-live="polite">
                          {points.length === 0
                            ? 'Select the first point on the map.'
                            : points.length === 1
                              ? 'Select the second point.'
                              : 'Both points set. Enter the distance between them.'}
                        </p>
                        {points.length === 2 && (
                          <label>
                            Distance in metres
                            <Input required name="distance" type="number" step="any" min="0.001" />
                          </label>
                        )}
                      </>
                    )}
                  </>
                ) : isZone ? (
                  <>
                    <label>
                      Zone name
                      <Input required name="name" defaultValue={zone?.name} />
                    </label>
                    <label>
                      Kind
                      <select name="kind" defaultValue={zone?.kind}>
                        {['stage', 'bar', 'food', 'camping', 'entrance', 'other'].map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Capacity
                      <Input
                        name="capacity"
                        type="number"
                        min="1"
                        max="2147483647"
                        placeholder="Optional"
                        defaultValue={zone?.capacity}
                      />
                    </label>
                    <label>
                      Zone colour
                      <Input name="color" type="color" defaultValue={zone?.color ?? '#bef950'} />
                    </label>
                    {drawing ? (
                      <p className="muted mt-4">
                        Click the map to add corners. Use at least three. Saving closes the polygon.
                      </p>
                    ) : (
                      <Button
                        type="button"
                        className="mt-4"
                        variant="outline"
                        onClick={() => setDrawing(true)}
                      >
                        Redraw boundary
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    <label>
                      Gateway ID
                      <Input
                        name="name"
                        required
                        readOnly={!!gateway}
                        pattern="[a-z0-9][a-z0-9\-]{0,31}"
                        defaultValue={gateway?.id}
                        placeholder="main-west"
                      />
                    </label>
                    <label>
                      Fallback zone
                      <select name="zone" defaultValue={String(gateway?.zoneId ?? '')}>
                        <option value="">None</option>
                        {site.zones.map((z) => (
                          <option key={z.id} value={String(z.id)}>
                            {z.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      RSSI at 1 m (dBm)
                      <Input
                        required
                        type="number"
                        step="any"
                        min="-127"
                        max="-0.01"
                        name="rssi"
                        defaultValue={gateway?.rssi1m ?? -59}
                      />
                    </label>
                    <label>
                      Path loss exponent
                      <Input
                        required
                        type="number"
                        min="0.01"
                        max="10"
                        step="any"
                        name="loss"
                        defaultValue={gateway?.pathLossN ?? 2.5}
                      />
                    </label>
                    <p className="muted mt-4">Click the map to place the gateway.</p>
                    {position && (
                      <p>
                        {position.x.toFixed(1)} m, {position.y.toFixed(1)} m
                      </p>
                    )}
                    {gateway && (
                      <Button
                        type="button"
                        variant="outline"
                        className="mt-3"
                        onClick={async () => {
                          if (
                            await ask({
                              title: 'Rotate the token of ' + gateway.id + '?',
                              body: 'The gateway stops reporting until it uses the new token.',
                              action: 'Rotate token',
                              danger: true,
                            })
                          )
                            write.mutate(() => siteApi.rotateToken({ id: gateway.id }))
                        }}
                      >
                        Rotate token
                      </Button>
                    )}
                  </>
                )}
                {!!points.length && (
                  <Button
                    className="mt-3"
                    type="button"
                    variant="secondary"
                    onClick={() => setPoints(points.slice(0, -1))}
                  >
                    <Icon icon={Undo03Icon} />
                    Undo point ({points.length})
                  </Button>
                )}
                <div className="flex gap-2 my-5">
                  <Button className="flex-1" disabled={disabled}>
                    Save changes
                  </Button>
                  {!isMap && (
                    <Button type="button" variant="secondary" onClick={() => reset(mode)}>
                      Cancel
                    </Button>
                  )}
                </div>
                {(zone || gateway) && (
                  <Button type="button" variant="destructive" onClick={remove}>
                    Delete {isZone ? 'zone' : 'gateway'}
                  </Button>
                )}
              </form>
            )}
            {write.error && <p role="alert">{message(write.error)}</p>}
          </fieldset>
        )}
        <div className="setupNext">
          <Link to="/lineup">
            <Icon icon={MusicNote03Icon} size={17} />
            <span>
              Lineup
              <small>
                {lineup.data ? count(lineup.data.performances.length, 'set') : 'Set times'}
              </small>
            </span>
            <Icon icon={ArrowRight01Icon} size={16} />
          </Link>
          {site.eventMode && (
            <Link to="/participation">
              <Icon icon={UserMultipleIcon} size={17} />
              <span>
                Bracelet handout
                <small>Opt-ins and retirement</small>
              </span>
              <Icon icon={ArrowRight01Icon} size={16} />
            </Link>
          )}
          <Link to="/demo">
            <Icon icon={TestTube01Icon} size={17} />
            <span>
              Demo settings
              <small>Individuals, simulation, seed</small>
            </span>
            <Icon icon={ArrowRight01Icon} size={16} />
          </Link>
        </div>
      </aside>
      <section className="canvas">
        <VenueMap
          site={site}
          editing
          selected={id}
          onSelect={select}
          points={points}
          coverage={
            mode === 'Gateways'
              ? site.gateways.map((g) =>
                  g.id === gateway?.id && points[0] ? { ...g, position: points[0] } : g,
                )
              : undefined
          }
          onPoint={!token && !write.isPending && (isMap || drawing || gateway) ? pick : undefined}
        />
      </section>
    </main>
  )
}
