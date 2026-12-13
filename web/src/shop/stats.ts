import { liveEnergy } from '@/energy/live'
import { sampleEnergy } from '@/energy/sample'
import type { GetWrappedResponse } from '@/gen/hackstage/v1/wrapped_pb'
import { design } from '@/wrapped/mascot'
import { musicMinutes, personality, ranked, topStage } from '@/wrapped/recap'

export type WrappedProfile = {
  id: string
  label: string
  source: 'preset' | 'bracelet' | 'custom'
  code: string
  festival: string
  topStage: string
  topStageMinutes: number
  crowdPercentBehind: number
  peakEnergy: number
  energeticMinutes: number
  peakWindow: string
  energyCurve: number[]
  archetype: string
  archetypeReason: string
  accentColor: string
  topArtist: string
  musicMinutes: number
  setsCount: number
}

export const STAGES = ['Main Stage', 'Horizon', 'Club East', 'North Stage', 'Sunrise'] as const

export const ARTISTS = [
  'Playboi Carti',
  'Yeat',
  'Future',
  'Don Toliver',
  'Tyla',
  'Killa Fonic',
  'Quavo',
  'Ski Mask the Slump God',
  'B.U.G. Mafia',
] as const

export const ARCHETYPES = [
  'The front-row loyalist',
  'The stage hopper',
  'The set collector',
  'The free spirit',
  'The social one',
  'The wanderer',
  'The snack scout',
] as const

export function buildEnergyCurve(peak: number, seed: number): number[] {
  const safePeak = Math.max(40, Math.min(100, peak))
  const peakCenter = 12 + (Math.abs(seed) % 14)
  return Array.from({ length: 32 }, (_, i) => {
    const dist = Math.abs(i - peakCenter)
    const bell = Math.exp(-(dist * dist) / 14) * (safePeak - 34)
    const wave = 9 * Math.sin(i * 0.7 + seed) + 6 * Math.cos(i * 1.3 + seed * 0.4)
    return Math.round(Math.max(18, Math.min(100, 32 + bell + wave)))
  })
}

export const PRESETS: WrappedProfile[] = [
  {
    id: 'loyalist',
    label: 'Front-Row Loyalist',
    source: 'preset',
    code: 'DEMO123456',
    festival: 'Beach, Please!',
    topStage: 'Main Stage',
    topStageMinutes: 168,
    crowdPercentBehind: 96,
    peakEnergy: 96,
    energeticMinutes: 127,
    peakWindow: '23:10 – 23:40',
    energyCurve: buildEnergyCurve(96, 3),
    archetype: 'The front-row loyalist',
    archetypeReason: 'Most of your music time was at Main Stage.',
    accentColor: design('The front-row loyalist').color,
    topArtist: 'Playboi Carti',
    musicMinutes: 318,
    setsCount: 5,
  },
  {
    id: 'hopper',
    label: 'Stage Hopper',
    source: 'preset',
    code: 'HOPPER2026',
    festival: 'Beach, Please!',
    topStage: 'Horizon',
    topStageMinutes: 114,
    crowdPercentBehind: 89,
    peakEnergy: 88,
    energeticMinutes: 104,
    peakWindow: '22:00 – 22:30',
    energyCurve: buildEnergyCurve(88, 7),
    archetype: 'The stage hopper',
    archetypeReason: 'You caught music on 5 stages.',
    accentColor: design('The stage hopper').color,
    topArtist: 'Yeat',
    musicMinutes: 274,
    setsCount: 6,
  },
  {
    id: 'collector',
    label: 'Set Collector',
    source: 'preset',
    code: 'ENCORE2026',
    festival: 'Beach, Please!',
    topStage: 'Club East',
    topStageMinutes: 142,
    crowdPercentBehind: 98,
    peakEnergy: 91,
    energeticMinutes: 118,
    peakWindow: '00:15 – 00:45',
    energyCurve: buildEnergyCurve(91, 11),
    archetype: 'The set collector',
    archetypeReason: '7 full sets in one festival.',
    accentColor: design('The set collector').color,
    topArtist: 'Killa Fonic',
    musicMinutes: 392,
    setsCount: 7,
  },
  {
    id: 'spirit',
    label: 'Free Spirit',
    source: 'preset',
    code: 'SPIRIT2026',
    festival: 'Beach, Please!',
    topStage: 'Sunrise',
    topStageMinutes: 96,
    crowdPercentBehind: 82,
    peakEnergy: 84,
    energeticMinutes: 89,
    peakWindow: '21:30 – 22:00',
    energyCurve: buildEnergyCurve(84, 15),
    archetype: 'The free spirit',
    archetypeReason: 'You let the festival take you wherever it went.',
    accentColor: design('The free spirit').color,
    topArtist: 'Don Toliver',
    musicMinutes: 215,
    setsCount: 4,
  },
]

export function profileFromWrapped(code: string, d: GetWrappedResponse): WrappedProfile {
  const stage = topStage(d)
  const sets = ranked(d)
  const topSet = sets[0]
  const music = musicMinutes(d) || d.totalMinutes
  const persona = personality(d)
  const energy = liveEnergy(d) ?? sampleEnergy(code, d)
  const seed = [...code].reduce((acc, ch) => acc + ch.charCodeAt(0), 0)
  const derivedPeak = Math.min(99, Math.max(68, Math.round(64 + (music % 35))))
  const peakEnergy = energy?.peak ?? derivedPeak
  const energeticMinutes = energy?.active ?? Math.max(24, Math.round(music * 0.38))
  const energyCurve = energy?.levels.length
    ? downsampleCurve(energy.levels, 32)
    : buildEnergyCurve(peakEnergy, seed)

  return {
    id: 'bracelet-' + code,
    label: code,
    source: 'bracelet',
    code,
    festival: d.festival || 'Beach, Please!',
    topStage: stage?.name ?? d.zones[0]?.name ?? 'Main Stage',
    topStageMinutes: stage?.minutes ?? d.zones[0]?.minutes ?? Math.round(music * 0.45),
    crowdPercentBehind: d.crowd?.percentBehind ?? 92,
    peakEnergy,
    energeticMinutes,
    peakWindow: energy?.window ?? '23:00 – 23:30',
    energyCurve,
    archetype: persona.name,
    archetypeReason: persona.why,
    accentColor: design(persona.name).color,
    topArtist: topSet?.artist ?? energy?.artist ?? 'Headliner Set',
    musicMinutes: music,
    setsCount: d.sets.length,
  }
}

function downsampleCurve(levels: number[], target: number): number[] {
  if (levels.length <= target) return levels
  const step = levels.length / target
  return Array.from({ length: target }, (_, i) => {
    const start = Math.floor(i * step)
    const end = Math.max(start + 1, Math.floor((i + 1) * step))
    const slice = levels.slice(start, end)
    return Math.round(slice.reduce((a, b) => a + b, 0) / slice.length)
  })
}

export function crowdRankLabel(percentBehind: number): string {
  if (percentBehind >= 100) return '#1 in crowd'
  const top = Math.max(1, 100 - percentBehind)
  return `Top ${top}%`
}

export function editionSerial(profile: WrappedProfile, dropCode: string): string {
  const stageCode = profile.topStage
    .replace(/[^A-Za-z]/g, '')
    .slice(0, 3)
    .toUpperCase()
    .padEnd(3, 'X')
  const energy = String(profile.peakEnergy).padStart(3, '0')
  const mins = String(profile.musicMinutes).padStart(3, '0')
  return `BP26-${dropCode}-${stageCode}-${energy}-${mins}`
}

export function buildAiPrompt(
  profile: WrappedProfile,
  teeName: string,
  garmentColor: string,
  artDirection: string,
): string {
  return [
    `High-fashion streetwear studio product photograph of a 280gsm boxy heavyweight cotton T-shirt in ${garmentColor} on a matte dark charcoal (#121417) backdrop.`,
    `Editorial capsule "${teeName}" personalized for ${profile.festival} Wrapped:`,
    `Archetype "${profile.archetype}" (accent ${profile.accentColor}),`,
    `Top Stage "${profile.topStage}" (${crowdRankLabel(profile.crowdPercentBehind)}),`,
    `Peak Energy ${profile.peakEnergy}/100 (${profile.energeticMinutes} active min),`,
    `#1 Set "${profile.topArtist}" (${profile.musicMinutes} live minutes).`,
    artDirection,
    'Screenprint risograph grain, museum-grade poster composition, zero garbled text.',
  ].join(' ')
}
