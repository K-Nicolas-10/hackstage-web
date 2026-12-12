import type { GetWrappedResponse } from '@/gen/hackstage/v1/wrapped_pb'
import { colors, crowdFigure, crowdLine, duration, personality, topStage } from './recap'

const W = 1080
const H = 1920
const PAD = 88
const display = '"Space Grotesk Variable", sans-serif'
const text = '"Inter Variable", sans-serif'

function fit(
  ctx: CanvasRenderingContext2D,
  value: string,
  weight: number,
  size: number,
  max: number,
  face = display,
) {
  let px = size
  do {
    ctx.font = `${weight} ${px}px ${face}`
    px -= 4
  } while (ctx.measureText(value).width > max && px > 24)
  return value
}

// drawCard renders the 9:16 share card. Story apps take this size without cropping.
export async function drawCard(d: GetWrappedResponse): Promise<Blob> {
  await Promise.all([
    document.fonts.load(`600 100px ${display}`),
    document.fonts.load(`500 40px ${text}`),
  ])
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const { bg, ink } = colors.lime
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = ink
  ctx.textBaseline = 'alphabetic'
  ctx.letterSpacing = '-2px'

  ctx.fillText(fit(ctx, d.festival, 600, 64, W - PAD * 2), PAD, 168)
  ctx.font = `500 40px ${text}`
  ctx.letterSpacing = '0px'
  ctx.fillText('Your festival, wrapped', PAD, 230)

  ctx.letterSpacing = '-8px'
  ctx.fillText(fit(ctx, duration(d.totalMinutes), 600, 190, W - PAD * 2), PAD, 470)
  ctx.letterSpacing = '0px'
  ctx.font = `500 40px ${text}`
  ctx.fillText('on site', PAD, 535)

  const stage = topStage(d)
  const type = personality(d)
  const half = (W - PAD * 2 - 48) / 2
  const pairs: [string, string, number][] = [
    ['Top stage', stage?.name ?? 'Still exploring', PAD],
    ['Festival type', type.name.replace(/^The /, ''), PAD + half + 48],
  ]
  for (const [label, value, x] of pairs) {
    ctx.font = `500 36px ${text}`
    ctx.letterSpacing = '0px'
    ctx.fillText(label, x, 680)
    ctx.letterSpacing = '-2px'
    ctx.fillText(fit(ctx, value, 600, 64, half), x, 752)
  }

  ctx.letterSpacing = '0px'
  ctx.font = `500 36px ${text}`
  ctx.fillText('Top artists', PAD, 900)
  const artists = [...d.sets].sort((a, b) => b.minutes - a.minutes).slice(0, 5)
  artists.forEach((s, i) => {
    const y = 990 + i * 104
    ctx.letterSpacing = '0px'
    ctx.font = `600 44px ${display}`
    ctx.fillText(String(i + 1), PAD, y)
    ctx.letterSpacing = '-2px'
    ctx.fillText(fit(ctx, s.artist, 600, 76, W - PAD * 2 - 80), PAD + 80, y)
  })
  if (!artists.length) {
    ctx.font = `500 40px ${text}`
    ctx.fillText('No full sets yet. The next one is yours.', PAD, 990)
  }

  ctx.letterSpacing = '0px'
  if (d.crowd) {
    ctx.fillRect(PAD, 1560, W - PAD * 2, 150)
    ctx.fillStyle = bg
    ctx.font = `600 64px ${display}`
    ctx.fillText(crowdFigure(d.crowd.percentBehind), PAD + 40, 1655)
    ctx.font = `500 32px ${text}`
    const words = crowdLine(d.crowd.percentBehind, d.crowd.zone, 'me').split(' ')
    const cut = Math.ceil(words.length / 2)
    ctx.fillText(words.slice(0, cut).join(' '), PAD + 230, 1625)
    ctx.fillText(words.slice(cut).join(' '), PAD + 230, 1670)
    ctx.fillStyle = ink
  }
  ctx.font = `500 30px ${text}`
  ctx.fillText('made with BPConnect', PAD, H - 96)

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Cannot draw the card'))), 'image/png'),
  )
}

export async function shareCard(blob: Blob, festival: string) {
  const file = new File([blob], 'festival-wrapped.png', { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: `${festival} Wrapped` })
      return
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
    }
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = file.name
  link.click()
  URL.revokeObjectURL(link.href)
}
