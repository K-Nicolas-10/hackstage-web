import { useEffect, useMemo, useRef, useState } from 'react'
import { zoom, zoomIdentity, zoomTransform, type ZoomTransform } from 'd3-zoom'
import { select } from 'd3-selection'
import { Add01Icon, MinusSignIcon, Layers01Icon, Location01Icon } from '@hugeicons/core-free-icons'
import { grouped } from './api'
import { Density } from './density'
import { Switch } from './components/ui/switch'
import { Button } from './components/ui/button'
import { Glide, Icon, MapPopover, Tool } from './common'
import { StaffLayer, Walkers } from './walkers'
import type { Staff } from './staff'
import type { GetSiteResponse, Zone } from './gen/hackstage/v1/site_pb'
import { gatewaysUsed, type Antenna } from './forecast'
import type { WatchResponse } from './gen/hackstage/v1/live_pb'

export type MapFrame = Pick<WatchResponse, 'bracelets' | 'zones' | 'crowd'> &
  Partial<Pick<WatchResponse, 'gateways'>>
export type XY = { x: number; y: number }
export function attendance(frame?: MapFrame) {
  if (!frame) return '–'
  if (!frame.crowd) return frame.bracelets.length
  return frame.crowd.total ? frame.crowd.total + '+' : '<5'
}
export function occupancy(z: Zone, frame?: MapFrame) {
  const count = frame?.zones.find((v) => v.zoneId === z.id)?.count ?? 0
  const hidden = frame?.crowd && count === 0
  const percent = z.capacity && !hidden ? Math.floor((count * 100) / z.capacity) : undefined
  return {
    count: frame?.crowd ? (count ? count + '+' : '<5') : count,
    percent,
    color: capacityColor(percent),
  }
}
export function capacityColor(percent?: number) {
  return percent === undefined
    ? '#4a8ad6'
    : percent >= 100
      ? '#e5566f'
      : percent >= 80
        ? '#d9a441'
        : '#8a8c92'
}
function level(percent?: number) {
  return percent === undefined ? 0 : percent >= 100 ? 2 : percent >= 80 ? 1 : 0
}
export type Arrow = { from: XY; to: XY; label: string; color: string }
// Areas with 3 or more gateways trilaterate and stay unpainted.
const coverageTiers = [
  { label: 'Unseen', color: '#e5566f', opacity: 0.45 },
  { label: '1 gateway', color: '#d9a441', opacity: 0.3 },
  { label: '2 gateways', color: '#4a8ad6', opacity: 0.22 },
]
function Coverage({ gateways, w, h }: { gateways: Antenna[]; w: number; h: number }) {
  const cell = Math.max(2, Math.max(w, h) / 150)
  const runs = []
  for (let y = 0; y < h; y += cell) {
    let start = 0,
      tier = -1
    for (let x = 0; x <= w; x += cell) {
      const next = x + cell / 2 < w ? gatewaysUsed(gateways, x + cell / 2, y + cell / 2) : -1
      if (next === tier) continue
      if (tier >= 0 && tier < coverageTiers.length)
        runs.push({ x: start, y, width: x - start, tier })
      start = x
      tier = next
    }
  }
  return (
    <g pointerEvents="none">
      {runs.map((r) => (
        <rect
          key={r.x + ',' + r.y}
          x={r.x}
          y={r.y}
          width={r.width}
          height={Math.min(cell, h - r.y)}
          fill={coverageTiers[r.tier].color}
          fillOpacity={coverageTiers[r.tier].opacity}
        />
      ))}
    </g>
  )
}
type Props = {
  site: GetSiteResponse
  frame?: MapFrame
  selected?: bigint | string
  onSelect?: (id?: bigint | string) => void
  points?: XY[]
  onPoint?: (p: XY) => void
  editing?: boolean
  replay?: boolean
  arrows?: Arrow[]
  coverage?: Antenna[]
  staff?: Staff[]
}
export function VenueMap({
  site,
  frame,
  selected,
  onSelect,
  points = [],
  onPoint,
  editing,
  replay,
  arrows = [],
  coverage,
  staff,
}: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const [transform, setTransform] = useState(zoomIdentity)
  const moved = useRef(false)
  const [behavior] = useState(() =>
    zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.01, 5000])
      .on('zoom', (e) => {
        if (e.sourceEvent) moved.current = true
        setTransform(e.transform)
      }),
  )
  const initial = useRef<ZoomTransform>(zoomIdentity)
  const [layers, setLayers] = useState({ Zones: true, Gateways: true, Bracelets: true, Map: true })
  const [showHeat, setHeat] = useState(!!replay)
  const heat = grouped(site) || showHeat
  const w = site.width * site.metresPerPx,
    h = site.height * site.metresPerPx
  const all = site.zones
    .flatMap((z) => z.polygon)
    .concat(site.gateways.flatMap((g) => (g.position ? [g.position] : [])))
  const xs = all.map((p) => p.x),
    ys = all.map((p) => p.y)
  const coverageLayer = useMemo(
    () => coverage && w > 0 && h > 0 && <Coverage gateways={coverage} w={w} h={h} />,
    [coverage, w, h],
  )
  const crop = !editing && site.zones.length > 0
  const [x0, y0, x1, y1] = crop
    ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    : [0, 0, w, h]
  useEffect(() => {
    const node = svg.current
    if (!node) return
    const surface = select(node)
    surface.call(behavior).on('dblclick.zoom', null)
    moved.current = false
    let size: { width: number; height: number } | undefined
    const resize = new ResizeObserver(() => {
      const { width, height } = node.getBoundingClientRect()
      const k = Math.max(
        0.01,
        Math.min(
          (width - 60) / Math.max(x1 - x0, 1),
          (height - (editing ? 36 : 116)) / Math.max(y1 - y0, 1),
        ),
      )
      initial.current = zoomIdentity
        .translate(width / 2, height / 2)
        .scale(k)
        .translate(-(x0 + x1) / 2, -(y0 + y1) / 2)
      // After a pan or zoom, a resize keeps that view and only re-centres it.
      const t = zoomTransform(node)
      surface.call(
        behavior.transform,
        moved.current && size
          ? zoomIdentity
              .translate(t.x + (width - size.width) / 2, t.y + (height - size.height) / 2)
              .scale(t.k)
          : initial.current,
      )
      size = { width, height }
    })
    resize.observe(node)
    return () => {
      resize.disconnect()
      surface.on('.zoom', null)
    }
  }, [behavior, x0, x1, y0, y1, editing])
  const levels = useRef<Map<bigint, number>>(undefined)
  const [ripples, setRipples] = useState(new Map<bigint, number>())
  useEffect(() => {
    if (!frame || editing) return
    const next = new Map(site.zones.map((z) => [z.id, level(occupancy(z, frame).percent)]))
    const risen = [...next].filter(([id, l]) => levels.current && l > (levels.current.get(id) ?? 0))
    levels.current = next
    if (risen.length)
      setRipples((r) => new Map([...r, ...risen.map(([id]) => [id, Date.now()] as const)]))
  }, [frame, site.zones, editing])
  const k = transform.k
  const at = (x: number, y: number) => `translate(${x} ${y}) scale(${1 / k})`
  const coords = (ps: XY[]) => ps.map((p) => p.x + ',' + p.y).join(' ')
  function scale(by: number) {
    moved.current = true
    if (svg.current) select(svg.current).call(behavior.scaleBy, by)
  }
  return (
    <div className={'map ' + (editing ? 'editor' : '')}>
      <svg
        ref={svg}
        className="surface"
        style={{ cursor: onPoint ? 'crosshair' : 'grab' }}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          const [x, y] = transform.invert([e.clientX - rect.left, e.clientY - rect.top])
          if (onPoint) {
            if (x >= 0 && y >= 0 && x <= w && y <= h) onPoint({ x, y })
          } else onSelect?.()
        }}
      >
        <g transform={transform.toString()}>
          {site.width > 0 && layers.Map && (
            <image
              href={'/map/image?v=' + site.imageVersion}
              width={w}
              height={h}
              preserveAspectRatio="none"
              pointerEvents="none"
            />
          )}
          {coverageLayer}
          {layers.Bracelets && heat && frame && w > 0 && h > 0 && (
            <Density dots={frame.crowd?.cells ?? frame.bracelets} w={w} h={h} />
          )}
          {layers.Bracelets &&
            !heat &&
            frame &&
            (replay ? (
              frame.bracelets.map((b) => (
                <circle key={b.braceletId} className="dot" cx={b.xM} cy={b.yM} r={2.6 / k} />
              ))
            ) : (
              <Walkers dots={frame.bracelets} r={2.6 / k} />
            ))}
          {layers.Zones &&
            site.zones.map((z) => {
              const { count, color } = occupancy(z, frame)
              const tint = editing ? z.color : color
              const active = selected === z.id
              const x = z.polygon.reduce((s, p) => s + p.x, 0) / z.polygon.length
              const y = Math.min(...z.polygon.map((p) => p.y))
              const span =
                (Math.max(...z.polygon.map((p) => p.x)) - Math.min(...z.polygon.map((p) => p.x))) *
                k
              const width = Math.min(z.name.length, 18) * 6.8 + 51
              return (
                <g
                  key={z.id}
                  className={onPoint ? '' : 'interactive'}
                  onClick={(e) => {
                    if (!onPoint) {
                      e.stopPropagation()
                      onSelect?.(z.id)
                    }
                  }}
                >
                  {ripples.has(z.id) && (
                    <polygon
                      key={ripples.get(z.id)}
                      className="ripple"
                      points={coords(z.polygon)}
                      fill="none"
                      stroke={tint}
                      vectorEffect="non-scaling-stroke"
                      strokeLinejoin="round"
                    />
                  )}
                  <polygon
                    className={
                      !editing && level(occupancy(z, frame).percent) === 2 ? 'full' : undefined
                    }
                    points={coords(z.polygon)}
                    fill={tint}
                    fillOpacity={active ? 0.35 : heat ? 0.04 : 0.13}
                    stroke={tint}
                    strokeWidth={active ? 3 : 1.5}
                    vectorEffect="non-scaling-stroke"
                    strokeLinejoin="round"
                  />
                  {(active || (!editing && span > width * 0.68)) && (
                    <g transform={at(x, y)}>
                      <rect
                        x={-width / 2}
                        y="-13"
                        width={width}
                        height="26"
                        rx="7"
                        fill="#0f1012"
                        stroke={active ? tint : '#2c2e32'}
                      />
                      <text x={-width / 2 + 9} y="4">
                        {z.name.length > 18 ? z.name.slice(0, 17) + '…' : z.name}
                      </text>
                      <text x={width / 2 - 9} y="4" textAnchor="end" fill={tint}>
                        {editing ? '•' : frame ? count : '–'}
                      </text>
                    </g>
                  )}
                </g>
              )
            })}
          {arrows.map((a) => {
            const angle = (Math.atan2(a.to.y - a.from.y, a.to.x - a.from.x) * 180) / Math.PI
            const width = a.label.length * 7.2 + 18
            return (
              <g
                key={[a.label, a.from.x, a.from.y, a.to.x, a.to.y].join(',')}
                className="wave"
                pointerEvents="none"
              >
                <line
                  x1={a.from.x}
                  y1={a.from.y}
                  x2={a.to.x}
                  y2={a.to.y}
                  stroke={a.color}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
                <path
                  transform={`translate(${a.to.x} ${a.to.y}) rotate(${angle}) scale(${1 / k})`}
                  d="M-12 -7L0 0L-12 7Z"
                  fill={a.color}
                />
                <g transform={at((a.from.x + a.to.x) / 2, (a.from.y + a.to.y) / 2)}>
                  <rect
                    x={-width / 2}
                    y="-12"
                    width={width}
                    height="24"
                    rx="7"
                    fill="#0f1012"
                    stroke={a.color}
                  />
                  <text y="4" textAnchor="middle" fill={a.color}>
                    {a.label}
                  </text>
                </g>
              </g>
            )
          })}
          {staff && <StaffLayer staff={staff} r={4.5 / k} />}
          {!replay &&
            layers.Gateways &&
            site.gateways.map((g) => {
              const p = g.position
              if (!p) return null
              const online = frame?.gateways?.find((v) => v.gatewayId === g.id)?.online
              const color = editing ? 'white' : online ? '#4a8ad6' : '#e5566f'
              return (
                <g
                  key={g.id}
                  transform={at(p.x, p.y)}
                  className={onPoint ? '' : 'interactive'}
                  onClick={(e) => {
                    if (!onPoint) {
                      e.stopPropagation()
                      onSelect?.(g.id)
                    }
                  }}
                >
                  <title>{g.id}</title>
                  <circle
                    r={selected === g.id ? 13 : 9}
                    fill="#0f1012"
                    stroke={color}
                    strokeWidth="1.5"
                  />
                  <path
                    d="M0 4V0M-3 -3Q0 -6 3 -3M-5 -5Q0 -10 5 -5"
                    fill="none"
                    stroke={color}
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  />
                </g>
              )
            })}
          {points.length > 0 && (
            <g pointerEvents="none">
              <polyline
                points={coords(points)}
                fill="#c1fc51"
                fillOpacity=".15"
                stroke="#c1fc51"
                strokeWidth={2 / k}
              />
              {points.map((p, i) => (
                <circle
                  key={i}
                  cx={p.x}
                  cy={p.y}
                  r={4 / k}
                  stroke="#121212"
                  strokeWidth={1 / k}
                  fill="#c1fc51"
                />
              ))}
            </g>
          )}
        </g>
      </svg>
      {coverage && (
        <div className="legend glass">
          <span>Positioning</span>
          {coverageTiers.flatMap((t) => [
            <i key={t.color} style={{ background: t.color }} />,
            t.label,
          ])}
          <i style={{ background: 'none', border: '1px solid #d6dada' }} />
          3+ for x/y
        </div>
      )}
      {!site.width && <div className="empty">No map yet. An admin can upload one in Setup.</div>}
      {!editing && (
        <>
          {grouped(site) ? (
            <div className="mapMode glass text-xs px-3 whitespace-nowrap">
              Groups of 5 · 20 m cells
            </div>
          ) : (
            <div className="mapMode glass" role="group" aria-label="Crowd display">
              {['Dots', 'Heatmap'].map((name, i) => (
                <button
                  key={name}
                  aria-pressed={layers.Bracelets && heat === !!i}
                  onClick={() => {
                    setHeat(!!i)
                    setLayers({ ...layers, Bracelets: true })
                  }}
                >
                  {name}
                </button>
              ))}
              <Glide />
            </div>
          )}
          {heat && layers.Bracelets ? (
            <div className="legend glass">
              Low density
              <div className="ramp" />
              High
            </div>
          ) : (
            <div className="legend glass">
              <span>Capacity</span>
              <i />
              Under 80%
              <i />
              80–99%
              <i />
              100%+
              <i />
              Unset
            </div>
          )}
        </>
      )}
      <div className="layers glass">
        <MapPopover
          label="Map layers"
          className="layerPanel"
          trigger={
            <Button
              type="button"
              aria-label="Map layers"
              title="Map layers"
              variant="ghost"
              size="icon"
            >
              <Icon icon={Layers01Icon} />
            </Button>
          }
        >
          {(Object.keys(layers) as (keyof typeof layers)[])
            .filter((key) => (!editing || key !== 'Bracelets') && (!replay || key !== 'Gateways'))
            .map((key) => (
              <label key={key}>
                {grouped(site) && key === 'Bracelets' ? 'Crowd' : key}
                <Switch
                  checked={layers[key]}
                  onCheckedChange={(v) => setLayers({ ...layers, [key]: v })}
                />
              </label>
            ))}
        </MapPopover>
      </div>
      <div className="zoom glass">
        <Tool title="Zoom in" icon={Add01Icon} onClick={() => scale(1.4)} />
        <Tool title="Zoom out" icon={MinusSignIcon} onClick={() => scale(1 / 1.4)} />
        <Tool
          title="Fit map"
          icon={Location01Icon}
          onClick={() => {
            moved.current = false
            if (svg.current) select(svg.current).call(behavior.transform, initial.current)
          }}
        />
      </div>
    </div>
  )
}
