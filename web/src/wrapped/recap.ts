import type { GetWrappedResponse, ZoneMinutes } from '@/gen/hackstage/v1/wrapped_pb'

export const colors = {
  lime: { bg: '#bcfa55', ink: '#101214' },
  pink: { bg: '#ff5ca8', ink: '#101214' },
  blue: { bg: '#2152ff', ink: '#ffffff' },
  orange: { bg: '#ff7a1a', ink: '#101214' },
  sand: { bg: '#f3ecdc', ink: '#101214' },
  night: { bg: '#101214', ink: '#f2f4f4' },
}
export const stageHues = ['#bcfa55', '#ff5ca8', '#4f7bff', '#ff7a1a', '#f3ecdc', '#ffd23f']

export function duration(minutes: number) {
  const h = Math.floor(minutes / 60)
  return h ? `${h} h ${minutes % 60} min` : `${minutes} min`
}

export function topStage(d: GetWrappedResponse): ZoneMinutes | undefined {
  return d.zones.find((z) => z.kind === 'stage')
}

export function personality(d: GetWrappedResponse) {
  const top = d.zones[0]
  const stages = d.zones.filter((z) => z.kind === 'stage')
  const music = stages.reduce((n, z) => n + z.minutes, 0)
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
