import type { GetWrappedResponse, SetSeen, ZoneMinutes } from '@/gen/hackstage/v1/wrapped_pb'

export const neon = '#00ff00'

export function duration(minutes: number) {
  const h = Math.floor(minutes / 60)
  return h ? `${h} h ${minutes % 60} min` : `${minutes} min`
}

// short sets a duration for the condensed display face, where spaces cost width.
export function short(minutes: number) {
  const h = Math.floor(minutes / 60)
  return h ? `${h}H ${String(minutes % 60).padStart(2, '0')}M` : `${minutes}M`
}

export function topStage(d: GetWrappedResponse): ZoneMinutes | undefined {
  return d.zones.find((z) => z.kind === 'stage')
}

export const musicMinutes = (d: GetWrappedResponse) =>
  d.zones.filter((z) => z.kind === 'stage').reduce((n, z) => n + z.minutes, 0)

export const ranked = (d: GetWrappedResponse) => [...d.sets].sort((a, b) => b.minutes - a.minutes)

export function personality(d: GetWrappedResponse) {
  const top = d.zones[0]
  const stages = d.zones.filter((z) => z.kind === 'stage')
  const music = musicMinutes(d)
  const visited = stages.filter((z) => z.minutes >= 10).length
  if (top && top.kind !== 'stage') {
    const name =
      top.kind === 'food'
        ? 'The snack scout'
        : top.kind === 'bar'
          ? 'The social one'
          : 'The wanderer'
    return { name, why: `More time at ${top.name} than at any stage.` }
  }
  if (stages[0] && music > 0 && stages[0].minutes * 2 >= music)
    return {
      name: 'The front-row loyalist',
      why: `Most of your music time was at ${stages[0].name}.`,
    }
  if (visited >= 4)
    return { name: 'The stage hopper', why: `You caught music on ${visited} stages.` }
  if (d.sets.length >= 4)
    return { name: 'The set collector', why: `${d.sets.length} full sets in one festival.` }
  return { name: 'The free spirit', why: 'You let the festival take you wherever it went.' }
}

export const crowdFigure = (percent: number) => (percent >= 100 ? '#1' : `${percent}%`)
export function crowdLine(percent: number, zone: string, who: 'you' | 'me') {
  return percent >= 100
    ? `No one in the crowd spent longer at ${zone} than ${who}.`
    : `of the crowd spent less time at ${zone} than ${who}.`
}

const setKey = (s: SetSeen) => `${s.artist}|${s.stage}|${s.startsAt?.seconds}`

// match blends how alike two attendees spent their zone minutes with the sets they shared.
export function match(me: GetWrappedResponse, friend: GetWrappedResponse) {
  const overlap = (a: Map<string, number>, b: Map<string, number>) => {
    let low = 0
    let high = 0
    for (const key of new Set([...a.keys(), ...b.keys()])) {
      low += Math.min(a.get(key) ?? 0, b.get(key) ?? 0)
      high += Math.max(a.get(key) ?? 0, b.get(key) ?? 0)
    }
    return high ? low / high : 0
  }
  const zones = (d: GetWrappedResponse) => new Map(d.zones.map((z) => [z.name, z.minutes]))
  const sets = (d: GetWrappedResponse) => new Map(d.night.map((s) => [setKey(s), s.minutes]))
  const theirs = new Set(friend.sets.map(setKey))
  return {
    percent: Math.round(
      ((overlap(zones(me), zones(friend)) + overlap(sets(me), sets(friend))) / 2) * 100,
    ),
    shared: me.sets.filter((s) => theirs.has(setKey(s))),
  }
}

export function guessOptions(d: GetWrappedResponse) {
  const answer = topStage(d)?.name
  if (!answer) return []
  const others = d.zones.filter((z) => z.kind === 'stage' && z.name !== answer).map((z) => z.name)
  const picks = [answer, ...others.slice(-2)]
  return picks.sort(
    (a, b) => ((a.length * 7 + a.charCodeAt(0)) % 5) - ((b.length * 7 + b.charCodeAt(0)) % 5),
  )
}
