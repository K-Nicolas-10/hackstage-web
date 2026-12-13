import { timestampMs, type Timestamp } from '@bufbuild/protobuf/wkt'
import type { GetWrappedResponse } from '@/gen/hackstage/v1/wrapped_pb'
import { design } from '@/wrapped/mascot'
import { musicMinutes, personality } from '@/wrapped/recap'

// drawRoad renders a 3:4 poster of the attendee's night: each stage they visited, the order they
// moved between them, and a timeline. Stage positions are illustrative, not the real site map.
const W = 1200
const H = 1600
const PAD = 72
const ink = '#111015'
const paper = '#fff9e9'
const dim = 'rgba(255, 249, 233, 0.55)'
const palette = ['#c1ff36', '#b89aff', '#ff90cc', '#ffda48', '#61e4fc', '#ff704e', '#ffa449']
const display = 'Anton'
const text = '"Montserrat Variable", sans-serif'

type Stop = { at: number; artist: string; stage: string; startsAt?: Timestamp }

const clock = (s: Stop) =>
  s.startsAt
    ? new Date(timestampMs(s.startsAt)).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : ''

function hash(value: string) {
  let h = 7
  for (const ch of value) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h
}

/** The sets worth drawing: at least five minutes, in play order, at most twelve. */
export function roadStops(d: GetWrappedResponse): Stop[] {
  return d.night
    .filter((s) => s.minutes >= 5)
    .slice(0, 12)
    .map((s, i) => ({ at: i + 1, artist: s.artist, stage: s.stage, startsAt: s.startsAt }))
}

export async function drawRoad(d: GetWrappedResponse): Promise<Blob> {
  await Promise.all([
    document.fonts.load(`400 100px ${display}`),
    document.fonts.load(`800 24px ${text}`),
    document.fonts.load(`600 24px ${text}`),
  ])
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const stops = roadStops(d)
  const accent = design(personality(d).name).color

  ctx.fillStyle = ink
  ctx.fillRect(0, 0, W, H)

  // Faint contour rings, as on the Wrapped slides.
  ctx.strokeStyle = paper
  ctx.lineWidth = 1.5
  ctx.globalAlpha = 0.07
  for (let i = 0; i < 14; i++) {
    ctx.beginPath()
    for (let s = 0; s <= 90; s++) {
      const t = (s / 90) * Math.PI * 2
      const r = (60 + i * 46) * (1 + 0.12 * Math.sin(3 * t + i * 0.5) + 0.05 * Math.sin(5 * t))
      const x = W / 2 + r * Math.cos(t) * 1.15
      const y = 760 + r * Math.sin(t) * 0.85
      if (s) ctx.lineTo(x, y)
      else ctx.moveTo(x, y)
    }
    ctx.stroke()
  }
  ctx.globalAlpha = 1

  // Header
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = accent
  ctx.font = `800 24px ${text}`
  ctx.letterSpacing = '4px'
  ctx.fillText(`${d.festival} · Wrapped`.toUpperCase(), PAD, PAD + 22)
  ctx.letterSpacing = '0px'
  ctx.font = `400 150px ${display}`
  ctx.fillStyle = paper
  ctx.fillText('YOUR ROAD', PAD, PAD + 182)
  ctx.fillStyle = accent
  ctx.fillText('THAT NIGHT', PAD, PAD + 330)

  // Stage layout: spread the stages around an ellipse, nudged by name so each night looks different.
  const stages = [...new Set(stops.map((s) => s.stage))]
  const cx = W / 2
  const cy = 790
  const nodes = new Map<string, { x: number; y: number; color: string; visits: number[] }>()
  stages.forEach((name, i) => {
    const h = hash(name)
    const angle =
      (i / Math.max(1, stages.length)) * Math.PI * 2 - Math.PI / 2 + ((h % 40) - 20) / 100
    const rx = stages.length === 1 ? 0 : 380 + (h % 60)
    const ry = stages.length === 1 ? 0 : 230 + ((h >> 4) % 50)
    nodes.set(name, {
      x: cx + rx * Math.cos(angle),
      y: cy + ry * Math.sin(angle),
      color: palette[i % palette.length],
      visits: [],
    })
  })
  stops.forEach((s) => nodes.get(s.stage)!.visits.push(s.at))

  // Route: a soft curve for each move to a new stage, in the destination's colour.
  ctx.lineCap = 'round'
  let moves = 0
  for (let i = 1; i < stops.length; i++) {
    const a = nodes.get(stops[i - 1].stage)!
    const b = nodes.get(stops[i].stage)!
    if (a === b) continue
    moves++
    const mx = (a.x + b.x) / 2
    const my = (a.y + b.y) / 2
    const bend = (moves % 2 ? 1 : -1) * 0.28
    const qx = mx - (b.y - a.y) * bend
    const qy = my + (b.x - a.x) * bend
    ctx.strokeStyle = b.color
    ctx.lineWidth = 7
    ctx.setLineDash([2, 16])
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.quadraticCurveTo(qx, qy, b.x, b.y)
    ctx.stroke()
    ctx.setLineDash([])
    // Arrow head, pointing along the curve's end tangent.
    const angle = Math.atan2(b.y - qy, b.x - qx)
    const tip = { x: b.x - Math.cos(angle) * 46, y: b.y - Math.sin(angle) * 46 }
    ctx.fillStyle = b.color
    ctx.beginPath()
    ctx.moveTo(tip.x + Math.cos(angle) * 18, tip.y + Math.sin(angle) * 18)
    ctx.lineTo(tip.x + Math.cos(angle + 2.4) * 18, tip.y + Math.sin(angle + 2.4) * 18)
    ctx.lineTo(tip.x + Math.cos(angle - 2.4) * 18, tip.y + Math.sin(angle - 2.4) * 18)
    ctx.fill()
  }

  // Stage nodes with their stop numbers.
  for (const [name, n] of nodes) {
    ctx.fillStyle = n.color
    ctx.beginPath()
    ctx.arc(n.x, n.y, 34, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = ink
    ctx.textAlign = 'center'
    ctx.font = `400 34px ${display}`
    ctx.fillText(String(n.visits[0]), n.x, n.y + 13)
    ctx.fillStyle = paper
    ctx.font = `400 40px ${display}`
    const below = n.y > cy
    const ly = below ? n.y + 84 : n.y - 56
    ctx.fillText(name.toUpperCase(), n.x, ly)
    if (n.visits.length > 1) {
      ctx.fillStyle = n.color
      ctx.font = `800 20px ${text}`
      ctx.letterSpacing = '2px'
      ctx.fillText(`STOPS ${n.visits.join(' · ')}`, n.x, ly + (below ? 30 : -42))
      ctx.letterSpacing = '0px'
    }
  }
  ctx.textAlign = 'left'

  // Timeline: two columns of numbered stops.
  const top = 1180
  ctx.strokeStyle = 'rgba(255, 249, 233, 0.14)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(PAD, top - 34)
  ctx.lineTo(W - PAD, top - 34)
  ctx.stroke()
  const col = (W - PAD * 2 - 40) / 2
  stops.forEach((s, i) => {
    const x = PAD + (i % 2) * (col + 40)
    const y = top + Math.floor(i / 2) * 52
    const color = nodes.get(s.stage)!.color
    ctx.fillStyle = color
    ctx.font = `400 30px ${display}`
    ctx.fillText(String(s.at).padStart(2, '0'), x, y)
    ctx.fillStyle = dim
    ctx.font = `600 20px ${text}`
    ctx.fillText(clock(s), x + 52, y - 4)
    const ax = x + 52 + ctx.measureText(clock(s)).width + 16
    ctx.fillStyle = paper
    ctx.font = `800 22px ${text}`
    let artist = s.artist
    while (ctx.measureText(artist).width > x + col - ax && artist.length > 4)
      artist = artist.slice(0, -2)
    if (artist !== s.artist) artist = artist.trimEnd() + '…'
    ctx.fillText(artist, ax, y - 4)
  })

  // Footer
  const first = stops[0]
  const last = stops.at(-1)
  ctx.fillStyle = dim
  ctx.font = `800 20px ${text}`
  ctx.letterSpacing = '3px'
  ctx.fillText(
    `${stops.length} SETS · ${stages.length} STAGES · ${musicMinutes(d)} MIN OF MUSIC`,
    PAD,
    H - PAD + 6,
  )
  ctx.textAlign = 'right'
  if (first && last) ctx.fillText(`${clock(first)} → ${clock(last)}`, W - PAD, H - PAD + 6)
  ctx.letterSpacing = '0px'

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not draw the poster'))),
      'image/png',
    ),
  )
}
