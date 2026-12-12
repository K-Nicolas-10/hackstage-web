import { sankey, sankeyLinkHorizontal } from 'd3-sankey'
import { useMemo, useState } from 'react'
import type { ZoneFlow } from './gen/hackstage/v1/analytics_pb'
import type { Zone } from './gen/hackstage/v1/site_pb'

type Node = { key: string; name: string; color: string; origin: boolean }
type Edge = { label: string; color: string }
// Greys in alternating tones, so neighbouring zones still read apart without colour.
export const colors = [
  '#f2f2f3',
  '#8a8c92',
  '#c9cacd',
  '#66676c',
  '#b0b1b5',
  '#56575c',
  '#dedfe1',
  '#77787d',
]

export function Flows({
  flows,
  zones,
  focus,
}: {
  flows: ZoneFlow[]
  zones: Zone[]
  focus?: string
}) {
  const [filter, setFilter] = useState(focus ?? '')
  const [hover, setHover] = useState<string>()
  const graph = useMemo(() => {
    const nodes = new Map<string, Node>()
    function node(id: bigint, origin: boolean) {
      const index = zones.findIndex((z) => z.id === id)
      const key = (origin ? 'from' : 'to') + id
      const n = {
        key,
        name: zones[index]?.name ?? 'Zone ' + id,
        color: colors[Math.max(index, 0) % colors.length],
        origin,
      }
      nodes.set(key, n)
      return n
    }
    const links = flows
      .filter((f) => !filter || String(f.sourceZone) === filter)
      .map((f) => {
        const a = node(f.sourceZone, true),
          b = node(f.targetZone, false)
        return {
          source: a.key,
          target: b.key,
          value: f.moves,
          color: a.color,
          label: a.name + ' → ' + b.name + ' · ' + f.moves.toLocaleString(),
        }
      })
    if (!links.length) return null
    const height = Math.max(
      300,
      Math.max(new Set(links.map((l) => l.source)).size, new Set(links.map((l) => l.target)).size) *
        42,
    )
    const layout = sankey<Node, Edge>()
      .nodeId((n) => n.key)
      .nodeWidth(9)
      .nodePadding(19)
      .extent([
        [152, 6],
        [668, height - 6],
      ])
    return { ...layout({ nodes: Array.from(nodes.values()), links }), height }
  }, [flows, zones, filter])
  const path = sankeyLinkHorizontal<Node, Edge>()
  return (
    <section className="reportCard flows">
      <div className="cardTop">
        <div>
          <h2>Crowd flow</h2>
          <p>Next zone entered within five minutes of leaving</p>
        </div>
        <select
          aria-label="Departure zone"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value)
            setHover(undefined)
          }}
        >
          <option value="">All departures</option>
          {zones.map((z) => (
            <option key={z.id} value={String(z.id)}>
              {z.name}
            </option>
          ))}
        </select>
      </div>
      {graph ? (
        <>
          <div className="flowScroll">
            <svg
              viewBox={'0 0 820 ' + graph.height}
              role="img"
              aria-label="Zone departures on the left and destinations on the right"
            >
              {graph.links.map((l) => (
                <path
                  key={l.index}
                  d={path(l) ?? ''}
                  fill="none"
                  stroke={l.color}
                  strokeWidth={Math.max(l.width ?? 0, 1)}
                  opacity={!hover ? 0.42 : hover === l.label ? 0.95 : 0.09}
                  onMouseEnter={() => setHover(l.label)}
                  onMouseLeave={() => setHover(undefined)}
                  onFocus={() => setHover(l.label)}
                  onBlur={() => setHover(undefined)}
                  tabIndex={0}
                  aria-label={l.label}
                >
                  <title>{l.label}</title>
                </path>
              ))}
              {graph.nodes.map((n) => {
                const y = (n.y0! + n.y1!) / 2
                return (
                  <g key={n.key}>
                    <rect
                      x={n.x0}
                      y={n.y0}
                      width={9}
                      height={Math.max(1, n.y1! - n.y0!)}
                      rx={2}
                      fill={n.color}
                    />
                    <text
                      x={n.origin ? 140 : 680}
                      y={y - 2}
                      textAnchor={n.origin ? 'end' : 'start'}
                    >
                      {n.name.length > 18 ? n.name.slice(0, 17) + '…' : n.name}
                      <tspan x={n.origin ? 140 : 680} dy={15} fill="#a2aaaf">
                        {n.value?.toLocaleString()}
                      </tspan>
                    </text>
                  </g>
                )
              })}
            </svg>
          </div>
          <div className="flowReadout">{hover ?? 'Top route · ' + graph.links[0].label}</div>
        </>
      ) : (
        <p className="noData">No matching transitions in this window.</p>
      )}
    </section>
  )
}
