import teeChrome from './assets/tee-chrome.jpg'
import teeEncore from './assets/tee-encore.jpg'
import teeFrequency from './assets/tee-frequency.jpg'
import teeKinetic from './assets/tee-kinetic.jpg'
import teeNocturne from './assets/tee-nocturne.jpg'
import teeTopography from './assets/tee-topography.jpg'
import { crowdRankLabel, type WrappedProfile } from './stats'

export type TeeSize = 'S' | 'M' | 'L' | 'XL' | 'XXL'
export const SIZES: TeeSize[] = ['S', 'M', 'L', 'XL', 'XXL']

export type TeeProduct = {
  id: string
  name: string
  line: string
  price: number
  /** Panel colour from the Wrapped mascot palette. */
  color: string
  image: string
  matchedArchetypes: string[]
  /** What gets printed on the back, from the attendee's own Wrapped. */
  back: (profile: WrappedProfile) => string
}

export const CATALOG: TeeProduct[] = [
  {
    id: 'contour',
    name: 'Contour',
    line: 'Sound rings from the front row',
    price: 29,
    color: '#c1ff36',
    image: teeTopography,
    matchedArchetypes: ['The front-row loyalist'],
    back: (p) => `${p.topStage} · ${crowdRankLabel(p.crowdPercentBehind)}`,
  },
  {
    id: 'heat',
    name: 'Heat',
    line: 'A dancer glowing in full colour',
    price: 29,
    color: '#ff90cc',
    image: teeKinetic,
    matchedArchetypes: ['The social one', 'The front-row loyalist'],
    back: (p) => `Peak energy ${p.peakEnergy}/100`,
  },
  {
    id: 'night-sky',
    name: 'Night Sky',
    line: 'Stars over the sea, stage to stage',
    price: 29,
    color: '#b89aff',
    image: teeNocturne,
    matchedArchetypes: ['The stage hopper', 'The wanderer'],
    back: (p) => `${p.setsCount} sets · ${p.topStage}`,
  },
  {
    id: 'encore',
    name: 'Encore',
    line: 'Sun, palms and one last song',
    price: 29,
    color: '#ffda48',
    image: teeEncore,
    matchedArchetypes: ['The set collector', 'The snack scout'],
    back: (p) => `${p.topArtist} · ${p.musicMinutes} min`,
  },
  {
    id: 'midnight',
    name: 'Midnight',
    line: 'Lasers cutting through the mist',
    price: 29,
    color: '#ff704e',
    image: teeFrequency,
    matchedArchetypes: ['The free spirit'],
    back: (p) => `${p.peakWindow} · ${p.peakEnergy}/100`,
  },
  {
    id: 'chrome',
    name: 'Chrome',
    line: 'A shiny loop of pure sound',
    price: 35,
    color: '#61e4fc',
    image: teeChrome,
    matchedArchetypes: ['The front-row loyalist', 'The set collector', 'The stage hopper'],
    back: (p) => `${p.archetype} · ${p.musicMinutes} min`,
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
