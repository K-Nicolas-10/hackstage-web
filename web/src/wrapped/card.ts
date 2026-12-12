import type { GetWrappedResponse } from '@/gen/hackstage/v1/wrapped_pb'
import { crowdFigure, crowdLine, neon, personality, ranked, short, topStage } from './recap'

const W = 1080
const H = 1920
const PAD = 84
const display = 'Anton'
const text = '"Montserrat Variable", sans-serif'

function fit(ctx: CanvasRenderingContext2D, value: string, size: number, max: number) {
  let px = size
  do {
    ctx.font = `400 ${px}px ${display}`
    px -= 4
  } while (ctx.measureText(value).width > max && px > 24)
  return value
}

function label(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  color = '#a1a1a1',
) {
  ctx.fillStyle = color
  ctx.font = `800 30px ${text}`
  ctx.letterSpacing = '3px'
  ctx.fillText(value.toUpperCase(), x, y)
  ctx.letterSpacing = '0px'
}

function triangle(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.fillStyle = neon
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x + size, y)
  ctx.lineTo(x + size / 2, y + size * 0.86)
  ctx.fill()
}

function backdrop(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#0a0a0a'
  ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = 'rgba(0, 255, 0, 0.16)'
  ctx.lineWidth = 3
  for (let i = 0; i < 12; i++) {
    const radius = 90 + i * 95
    ctx.beginPath()
    for (let step = 0; step <= 96; step++) {
      const t = (step / 96) * Math.PI * 2
      const r = radius * (1 + 0.13 * Math.sin(3 * t + i * 0.55) + 0.06 * Math.sin(5 * t + i * 1.1))
      const px = W * 0.78 + r * Math.cos(t)
      const py = H * 0.3 + r * Math.sin(t)
      if (step) ctx.lineTo(px, py)
      else ctx.moveTo(px, py)
    }
    ctx.stroke()
  }
  // Sparse speckles read as film grain. Full per-pixel noise makes the PNG slow to encode and large to share.
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = `rgba(255, 255, 255, ${0.03 + Math.random() * 0.07})`
    ctx.fillRect(Math.random() * W, Math.random() * H, 2, 2)
  }
}

// drawCard renders the 9:16 share card. Story apps take this size without cropping.
export async function drawCard(d: GetWrappedResponse): Promise<Blob> {
  await Promise.all([
    document.fonts.load(`400 100px ${display}`),
    document.fonts.load(`800 30px ${text}`),
  ])
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  ctx.textBaseline = 'alphabetic'
  backdrop(ctx)

  triangle(ctx, PAD, 118, 46)
  ctx.fillStyle = '#f5f5f5'
  ctx.fillText(fit(ctx, d.festival.toUpperCase(), 76, W - PAD * 2 - 70), PAD + 66, 160)
  label(ctx, 'Wrapped · my festival', PAD, 226, neon)

  ctx.fillStyle = neon
  ctx.fillText(fit(ctx, short(d.totalMinutes), 300, W - PAD * 2), PAD, 540)
  label(ctx, 'on site', PAD, 600, '#f5f5f5')

  const stage = topStage(d)
  const type = personality(d)
  const half = (W - PAD * 2 - 48) / 2
  const pairs: [string, string, number][] = [
    ['Top stage', stage?.name ?? 'Still exploring', PAD],
    ['Festival type', type.name.replace(/^The /, ''), PAD + half + 48],
  ]
  for (const [title, value, x] of pairs) {
    label(ctx, title, x, 720)
    ctx.fillStyle = '#f5f5f5'
    ctx.fillText(fit(ctx, value.toUpperCase(), 84, half), x, 810)
  }

  label(ctx, 'Top artists', PAD, 940)
  const artists = ranked(d).slice(0, 5)
  artists.forEach((s, i) => {
    const y = 1050 + i * 112
    ctx.fillStyle = neon
    ctx.font = `400 64px ${display}`
    ctx.fillText(String(i + 1), PAD, y)
    ctx.fillStyle = '#f5f5f5'
    ctx.fillText(fit(ctx, s.artist.toUpperCase(), 92, W - PAD * 2 - 90), PAD + 90, y)
  })
  if (!artists.length) {
    ctx.fillStyle = '#f5f5f5'
    ctx.font = `600 40px ${text}`
    ctx.fillText('No full sets yet. The next one is yours.', PAD, 1050)
  }

  if (d.crowd) {
    ctx.fillStyle = neon
    ctx.beginPath()
    ctx.roundRect(PAD, 1600, W - PAD * 2, 150, 75)
    ctx.fill()
    ctx.fillStyle = '#0a0a0a'
    ctx.font = `400 76px ${display}`
    ctx.fillText(crowdFigure(d.crowd.percentBehind), PAD + 56, 1702)
    ctx.font = `700 30px ${text}`
    const words = crowdLine(d.crowd.percentBehind, d.crowd.zone, 'me').split(' ')
    const cut = Math.ceil(words.length / 2)
    ctx.fillText(words.slice(0, cut).join(' '), PAD + 250, 1664)
    ctx.fillText(words.slice(cut).join(' '), PAD + 250, 1706)
  }
  label(ctx, 'made with BPConnect', PAD, H - 90)

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Cannot draw the card'))),
      'image/jpeg',
      0.92,
    ),
  )
}

// send opens the phone share sheet. It returns false when it fell back to a download or a copy.
async function send(data: ShareData, fallback: () => unknown) {
  if (navigator.canShare?.(data)) {
    try {
      await navigator.share(data)
      return true
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return true
    }
  }
  await fallback()
  return false
}

export function shareCard(blob: Blob, festival: string) {
  const file = new File([blob], 'festival-wrapped.jpg', { type: 'image/jpeg' })
  return send({ files: [file], title: `${festival} Wrapped` }, () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = file.name
    link.click()
    URL.revokeObjectURL(link.href)
  })
}

export function shareInvite(url: string, festival: string) {
  return send({ url, title: `Compare our ${festival} Wrapped` }, () =>
    navigator.clipboard.writeText(url),
  )
}
