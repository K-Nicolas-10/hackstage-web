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
