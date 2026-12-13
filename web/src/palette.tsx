import { useEffect, useMemo, useRef, useState } from 'react'
import { Dialog, Tooltip } from 'radix-ui'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, type NavigateOptions } from '@tanstack/react-router'
import { timestampMs } from '@bufbuild/protobuf/wkt'
import {
  Activity01Icon,
  ChartHistogramIcon,
  Logout03Icon,
  MapsIcon,
  MusicNote03Icon,
  TestTube01Icon,
  Search01Icon,
  Settings02Icon,
  Time01Icon,
  UserMultipleIcon,
  Wifi01Icon,
  Location01Icon,
} from '@hugeicons/core-free-icons'
import { lineupApi, siteOptions } from '@/api'
import { Icon } from '@/common'
import { useStream } from '@/stream'

type Item = {
  id: string
  group: string
  label: string
  hint?: string
  icon: Parameters<typeof Icon>[0]['icon']
  run: () => void
}

function rank(item: Item, terms: string[]) {
  const label = item.label.toLowerCase()
  const text = label + ' ' + (item.hint ?? '').toLowerCase() + ' ' + item.group.toLowerCase()
  if (!terms.every((t) => text.includes(t))) return -1
  return terms.reduce((s, t) => s + (label.startsWith(t) ? 3 : label.includes(t) ? 2 : 1), 0)
}

const mac = /Mac|iPhone|iPad/.test(navigator.platform)

export function CommandPalette({ admin, signOut }: { admin: boolean; signOut: () => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [active, setActive] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const site = useQuery(siteOptions)
  const lineup = useQuery({
    queryKey: ['lineup'],
    queryFn: ({ signal }) => lineupApi.listPerformances({}, { signal }),
    enabled: open,
  })
  const { frame } = useStream()

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const items = useMemo(() => {
    const go = (to: NavigateOptions) => () => void navigate(to)
    const pages: Item[] = [
      { id: 'p-live', group: 'Pages', label: 'Live map', icon: MapsIcon, run: go({ to: '/live' }) },
      {
        id: 'p-intel',
        group: 'Pages',
        label: 'Intelligence',
        hint: 'artist rankings report',
        icon: Activity01Icon,
        run: go({ to: '/intelligence' }),
      },
      {
        id: 'p-replay',
        group: 'Pages',
        label: 'Replay',
        icon: Time01Icon,
        run: go({ to: '/replay' }),
      },
      {
        id: 'p-analytics',
        group: 'Pages',
        label: 'Analytics',
        hint: 'footfall dwell flows incidents',
        icon: ChartHistogramIcon,
        run: go({ to: '/analytics' }),
      },
      {
        id: 'p-lineup',
        group: 'Pages',
        label: 'Lineup',
        hint: 'sets artists schedule',
        icon: MusicNote03Icon,
        run: go({ to: '/lineup' }),
      },
    ]
    if (admin) {
      pages.push({
        id: 'p-setup',
        group: 'Pages',
        label: 'Site setup',
        hint: 'map zones gateways',
        icon: Settings02Icon,
        run: go({ to: '/setup' }),
      })
      pages.push({
        id: 'p-demo',
        group: 'Pages',
        label: 'Demo settings',
        hint: 'individuals simulation seed beach please',
        icon: TestTube01Icon,
        run: go({ to: '/demo' }),
      })
      if (site.data?.eventMode)
        pages.push({
          id: 'p-handout',
          group: 'Pages',
          label: 'Bracelet handout',
          hint: 'participation opt-in',
          icon: UserMultipleIcon,
          run: go({ to: '/participation' }),
        })
    }
    const count = (id: bigint) => frame?.zones.find((z) => z.zoneId === id)?.count
    const zones: Item[] = (site.data?.zones ?? []).map((z) => ({
      id: 'z-' + z.id,
      group: 'Zones',
      label: z.name,
      hint:
        z.kind +
        (frame && !frame.crowd
          ? ' · ' + (count(z.id) ?? 0) + (z.capacity ? ' / ' + z.capacity : '') + ' now'
          : ''),
      icon: Location01Icon,
      run: go({ to: '/live', search: { zone: String(z.id) } }),
    }))
    const gateways: Item[] = (site.data?.gateways ?? []).map((g) => {
      const online = frame?.gateways.find((h) => h.gatewayId === g.id)?.online
      return {
        id: 'g-' + g.id,
        group: 'Gateways',
        label: g.id,
        hint: frame ? (online ? 'online' : 'offline') : 'gateway',
        icon: Wifi01Icon,
        run: go({ to: '/live', search: { gateway: g.id } }),
      }
    })
    const now = Date.now()
    const artists: Item[] = (lineup.data?.performances ?? []).map((p) => {
      const start = timestampMs(p.startsAt!)
      const end = timestampMs(p.endsAt!)
      const playing = start <= now && now < end
      const time = new Date(start).toLocaleTimeString('en-GB', {
        timeZone: site.data?.timezone,
        hour: '2-digit',
        minute: '2-digit',
      })
      return {
        id: 'a-' + p.id,
        group: 'Artists',
        label: p.artist,
        hint: p.stage + ' · ' + (playing ? 'on stage now' : end <= now ? 'played ' + time : time),
        icon: MusicNote03Icon,
        run:
          playing && p.zoneId
            ? go({ to: '/live', search: { zone: String(p.zoneId) } })
            : go({ to: '/lineup' }),
      }
    })
    const actions: Item[] = [
      {
        id: 'x-replay',
        group: 'Actions',
        label: 'Replay the last 15 minutes',
        icon: Time01Icon,
        run: go({
          to: '/replay',
          search: { at: Math.floor((now - 15 * 60_000) / 10_000) * 10_000 },
        }),
      },
      { id: 'x-out', group: 'Actions', label: 'Sign out', icon: Logout03Icon, run: signOut },
    ]
    return [...pages, ...zones, ...artists, ...gateways, ...actions]
  }, [admin, site.data, lineup.data, frame, navigate, signOut])

  const terms = text.toLowerCase().split(/\s+/).filter(Boolean)
  const results = terms.length
    ? items
        .map((item) => ({ item, score: rank(item, terms) }))
        .filter((r) => r.score >= 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 30)
        .map((r) => r.item)
    : items.filter((i) => i.group === 'Pages' || i.group === 'Actions' || i.group === 'Zones')
  const current = Math.min(active, Math.max(0, results.length - 1))

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [current, text])

  function choose(item?: Item) {
    if (!item) return
    setOpen(false)
    item.run()
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) {
          setText('')
          setActive(0)
        }
      }}
    >
      <Tooltip.Root>
        <Dialog.Trigger asChild>
          <Tooltip.Trigger asChild>
            <button className="paletteTrigger" aria-label="Search and jump">
              <Icon icon={Search01Icon} size={18} />
            </button>
          </Tooltip.Trigger>
        </Dialog.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content className="tooltip" side="right" sideOffset={10}>
            Search <kbd>{mac ? '⌘' : 'Ctrl'} K</kbd>
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
      <Dialog.Portal>
        <Dialog.Overlay className="paletteOverlay" />
        <Dialog.Content
          className="palette"
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <Dialog.Title className="sr-only">Search and jump</Dialog.Title>
          <div className="paletteInput">
            <Icon icon={Search01Icon} size={18} />
            <input
              autoFocus
              role="combobox"
              aria-expanded="true"
              aria-controls="palette-results"
              aria-activedescendant={results[current] && 'palette-' + results[current].id}
              placeholder="Zones, artists, gateways, pages…"
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setActive(0)
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  const step = e.key === 'ArrowDown' ? 1 : -1
                  setActive((current + step + results.length) % Math.max(1, results.length))
                } else if (e.key === 'Enter') {
                  e.preventDefault()
                  choose(results[current])
                }
              }}
            />
            <kbd>Esc</kbd>
          </div>
          <div className="paletteList" id="palette-results" role="listbox" ref={list}>
            {results.map((item, i) => (
              <div key={item.id}>
                {(i === 0 || results[i - 1].group !== item.group) && !terms.length && (
                  <h3>{item.group}</h3>
                )}
                <div
                  id={'palette-' + item.id}
                  role="option"
                  aria-selected={i === current}
                  onPointerMove={() => i !== current && setActive(i)}
                  onClick={() => choose(item)}
                >
                  <Icon icon={item.icon} size={16} />
                  <span>{item.label}</span>
                  {item.hint && <small>{item.hint}</small>}
                  {terms.length > 0 && <em>{item.group}</em>}
                </div>
              </div>
            ))}
            {!results.length && <p className="paletteEmpty">No matches for “{text}”</p>}
          </div>
          <footer className="paletteHelp">
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd> move
            </span>
            <span>
              <kbd>↵</kbd> open
            </span>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
