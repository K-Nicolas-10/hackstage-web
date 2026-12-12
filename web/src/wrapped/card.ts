import type { Energy } from '@/energy/sample'
import { design, paintMascot } from './mascot'
import type { GetWrappedResponse } from '@/gen/hackstage/v1/wrapped_pb'
import { crowdFigure, crowdLine, personality, ranked, short, topStage } from './recap'

const W = 1080
const H = 1920
const PAD = 68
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

// drawCard renders the 9:16 share card. Story apps take this size without cropping.
export async function drawCard(d: GetWrappedResponse, energy?: Energy): Promise<Blob> {
  await Promise.all([
    document.fonts.load(`400 100px ${display}`),
    document.fonts.load(`800 30px ${text}`),
  ])
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  ctx.textBaseline = 'alphabetic'
  const type = personality(d)
  const { color } = design(type.name)
  const ink = '#111015'
  const paper = '#fff9e9'
  const width = W - PAD * 2
  ctx.fillStyle = ink
  ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = color
  ctx.lineWidth = 2
  for (let i = 0; i < 16; i++) {
    ctx.beginPath()
    ctx.ellipse(W / 2, 482, 340 + i * 36, 165 + i * 20, -0.36, 0, Math.PI * 2)
    ctx.globalAlpha = 0.32
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  ctx.textAlign = 'center'
  ctx.fillStyle = paper
  ctx.fillText(fit(ctx, d.festival.toUpperCase(), 76, width), W / 2, 146, width)
  label(ctx, 'Festival Wrapped', W / 2, 202, color)
  ctx.save()
  ctx.translate(240, 202)
  paintMascot(ctx, type.name)
  ctx.restore()
  ctx.save()
  ctx.translate(W / 2, 850)
  ctx.rotate(-0.05)
  ctx.fillStyle = color
  ctx.fillRect(-600, -96, 1200, 192)
  ctx.fillStyle = ink
  ctx.fillText(fit(ctx, type.name.toUpperCase(), 144, width), 0, 49, width)
  ctx.restore()
  ctx.textAlign = 'left'
  const half = (width - 32) / 2
  const metrics = [
    ['On site', short(d.totalMinutes)],
    ['Top stage', topStage(d)?.name ?? 'Still exploring'],
  ]
  metrics.forEach(([key, value], i) => {
    const x = PAD + i * (half + 32)
    label(ctx, key, x, 1040, color)
    ctx.fillStyle = paper
    ctx.fillText(fit(ctx, value.toUpperCase(), 86, half), x, 1140, half)
  })
  if (energy) {
    ctx.fillStyle = color
    ctx.fillRect(PAD, 1172, width, 126)
    ctx.fillStyle = ink
    ctx.font = '400 49px Anton'
    ctx.fillText(
      energy.active + ' ACTIVE MIN   /   ' + energy.peak + ' PEAK',
      PAD + 24,
      1230,
      width - 48,
    )
    ctx.font = '800 28px ' + text
    ctx.fillText(
      [energy.window, energy.artist, energy.stage].filter(Boolean).join('  ·  ').toUpperCase(),
      PAD + 24,
      1274,
      width - 48,
    )
  }
  label(ctx, 'My lineup', PAD, energy ? 1356 : 1240, color)
  const artists = ranked(d).slice(0, 5)
  artists.forEach((s, i) => {
    const y = energy ? 1420 + i * 57 : 1328 + i * 78
    ctx.fillStyle = color
    ctx.font = '400 48px Anton'
    ctx.fillText('0' + (i + 1), PAD, y)
    ctx.fillStyle = paper
    ctx.fillText(
      fit(ctx, s.artist.toUpperCase(), energy ? 48 : 68, width - 100),
      PAD + 96,
      y,
      width - 100,
    )
  })
  if (!artists.length) label(ctx, 'No full sets yet', PAD, 1330, paper)
  if (d.crowd) {
    ctx.fillStyle = color
    ctx.font = '400 72px Anton'
    ctx.fillText(crowdFigure(d.crowd.percentBehind), PAD, 1756, 200)
    ctx.fillStyle = paper
    ctx.font = '700 28px ' + text
    const words = crowdLine(d.crowd.percentBehind, d.crowd.zone, 'me').split(' ')
    const mid = Math.ceil(words.length / 2)
    ctx.fillText(words.slice(0, mid).join(' '), PAD + 214, 1720, width - 214)
    ctx.fillText(words.slice(mid).join(' '), PAD + 214, 1758, width - 214)
  }
  ctx.textAlign = 'center'
  label(ctx, 'Made with BPConnect', W / 2, H - 74, color)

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

export async function shareInvite(url: string, festival: string) {
  try {
    const shared = await send({ url, title: `Compare our ${festival} Wrapped` }, () =>
      navigator.clipboard.writeText(url),
    )
    return shared ? '' : 'Link copied'
  } catch {
    return url
  }
}
