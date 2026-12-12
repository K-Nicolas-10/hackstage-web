import teeChrome from './assets/tee-chrome.jpg'
import teeEncore from './assets/tee-encore.jpg'
import teeFrequency from './assets/tee-frequency.jpg'
import teeKinetic from './assets/tee-kinetic.jpg'
import teeNocturne from './assets/tee-nocturne.jpg'
import teeTopography from './assets/tee-topography.jpg'
import { crowdRankLabel, type WrappedProfile } from './stats'

export type TeeSize = 'S' | 'M' | 'L' | 'XL' | 'XXL'

export type PrintFinishId = 'studio' | 'risograph' | 'thermal' | 'chrome'

export type ImprintMode = 'woven' | 'backspec' | 'pure'

export type StatFocus = 'stage' | 'energy' | 'soundtrack'

export type PrintFinish = {
  id: PrintFinishId
  label: string
  note: string
  cssFilter: string
  accentTint: string
}

export type TeeProduct = {
  id: string
  dropCode: string
  name: string
  subtitle: string
  price: number
  fabric: string
  garmentColor: string
  garmentHex: string
  inkPalette: string[]
  image: string
  matchedArchetypes: string[]
  statFocus: StatFocus
  artDirection: string
  statTagline: (profile: WrappedProfile) => string
}

export const SIZES: TeeSize[] = ['S', 'M', 'L', 'XL', 'XXL']

export const PRINT_FINISHES: PrintFinish[] = [
  {
    id: 'studio',
    label: 'Raw Screenprint',
    note: 'Matte plastisol ink on 280gsm cotton',
    cssFilter: 'none',
    accentTint: 'transparent',
  },
  {
    id: 'risograph',
    label: 'Acid Risograph',
    note: 'High-contrast acid lime overprint shift',
    cssFilter: 'contrast(1.12) saturate(1.22)',
    accentTint: 'rgba(188, 250, 85, 0.12)',
  },
  {
    id: 'thermal',
    label: 'Ultraviolet Pulse',
    note: 'Heat-reactive violet & coral color grade',
    cssFilter: 'contrast(1.08) saturate(1.28) hue-rotate(-14deg)',
    accentTint: 'rgba(184, 154, 255, 0.13)',
  },
  {
    id: 'chrome',
    label: 'Chrome Halftone',
    note: 'Desaturated silver foil gallery proof',
    cssFilter: 'contrast(1.18) saturate(0.45) brightness(1.04)',
    accentTint: 'rgba(97, 228, 252, 0.08)',
  },
]

export const CATALOG: TeeProduct[] = [
  {
    id: 'sub-bass-topography',
    dropCode: '01',
    name: 'Sub-Bass Topography',
    subtitle: 'Acid-lime contour rings & brutalist sound monolith',
    price: 64,
    fabric: '280gsm Organic Heavyweight · Boxy Drop-Shoulder',
    garmentColor: 'Washed Acid Black',
    garmentHex: '#1d1f21',
    inkPalette: ['#c1ff36', '#e6ece8', '#6e767d'],
    image: teeTopography,
    matchedArchetypes: ['The front-row loyalist'],
    statFocus: 'stage',
    artDirection:
      'Radiating topographic soundwave contours mapped to your top stage loyalty and barrier minutes.',
    statTagline: (p) => `${p.topStage} · ${crowdRankLabel(p.crowdPercentBehind)}`,
  },
  {
    id: 'kinetic-pulse',
    dropCode: '02',
    name: 'Kinetic Pulse 096',
    subtitle: 'Infrared thermal dancer silhouette & aura bleed',
    price: 68,
    fabric: '280gsm Slub Cotton · Vintage Chalk Dye',
    garmentColor: 'Vintage Bone Chalk',
    garmentHex: '#ebe4d6',
    inkPalette: ['#c1ff36', '#b89aff', '#ff704e'],
    image: teeKinetic,
    matchedArchetypes: ['The social one', 'The front-row loyalist'],
    statFocus: 'energy',
    artDirection:
      'Thermal infrared risograph aura driven by your 30-minute peak bracelet energy window.',
    statTagline: (p) => `${p.peakEnergy}/100 Peak · ${p.energeticMinutes} Active Min`,
  },
  {
    id: 'stage-hopper-nocturne',
    dropCode: '03',
    name: 'Stage Hopper Nocturne',
    subtitle: 'Celestial laser constellations over coastal waves',
    price: 64,
    fabric: '280gsm Mineral-Wash Cotton · Relaxed Boxy Fit',
    garmentColor: 'Mineral Obsidian',
    garmentHex: '#22242c',
    inkPalette: ['#b89aff', '#61e4fc', '#f2f4f4'],
    image: teeNocturne,
    matchedArchetypes: ['The stage hopper', 'The wanderer'],
    statFocus: 'stage',
    artDirection:
      'Japanese streetwear airbrush star-chart tracing your late-night path between festival stages.',
    statTagline: (p) => `${p.setsCount} Sets Caught · ${p.topStage}`,
  },
  {
    id: 'solar-encore-archive',
    dropCode: '04',
    name: 'Solar Encore Archive',
    subtitle: 'Melting chrome vinyl, coastal palms & prism beams',
    price: 66,
    fabric: '290gsm Garment-Dyed Jersey · Heavy Rib Collar',
    garmentColor: 'Sun-Faded Moss',
    garmentHex: '#2f342c',
    inkPalette: ['#ffda48', '#ff704e', '#c1ff36'],
    image: teeEncore,
    matchedArchetypes: ['The set collector', 'The snack scout'],
    statFocus: 'soundtrack',
    artDirection:
      'Neo-psychedelic bootleg collage honoring your marathon soundtrack and #1 artist set.',
    statTagline: (p) => `${p.topArtist} · ${p.musicMinutes} Min Live`,
  },
  {
    id: 'midnight-frequency',
    dropCode: '05',
    name: 'Midnight Frequency',
    subtitle: 'Oil-pastel stage lasers cutting midnight mist',
    price: 62,
    fabric: '280gsm Enzyme-Washed Coal · Puff Ink Back',
    garmentColor: 'Washed Coal',
    garmentHex: '#181a1d',
    inkPalette: ['#ff704e', '#c1ff36', '#4654a3'],
    image: teeFrequency,
    matchedArchetypes: ['The free spirit'],
    statFocus: 'energy',
    artDirection:
      'Painterly oil-pastel chiaroscuro layered with sharp laser shards timed to your peak set.',
    statTagline: (p) => `${p.peakWindow} · ${p.peakEnergy} Pulse`,
  },
  {
    id: 'chrome-soundwave',
    dropCode: '06',
    name: 'Chrome Soundwave 26',
    subtitle: 'Liquid-chrome torus inside iridescent prism grid',
    price: 72,
    fabric: '300gsm Acid-Washed Slate · Metallic Foil Ink',
    garmentColor: 'Acid-Wash Slate',
    garmentHex: '#353a3f',
    inkPalette: ['#c1ff36', '#d8dee4', '#61e4fc'],
    image: teeChrome,
    matchedArchetypes: ['The front-row loyalist', 'The set collector', 'The stage hopper'],
    statFocus: 'soundtrack',
    artDirection:
      'Brutalist Y2K sculptural chrome ring calibrated to all three of your Wrapped telemetry stats.',
    statTagline: (p) => `${p.archetype} · ${p.musicMinutes} Min`,
  },
]

export function isMatched(tee: TeeProduct, profile: WrappedProfile): boolean {
  return tee.matchedArchetypes.includes(profile.archetype)
}

export function featuredTeeFor(profile: WrappedProfile): TeeProduct {
  const direct = CATALOG.find((t) => t.matchedArchetypes[0] === profile.archetype)
  if (direct) return direct
  const secondary = CATALOG.find((t) => t.matchedArchetypes.includes(profile.archetype))
  return secondary ?? CATALOG[0]
}
