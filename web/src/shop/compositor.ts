import type { ImprintMode, PrintFinish, TeeProduct, TeeSize } from './catalog'
import { crowdRankLabel, editionSerial, type WrappedProfile } from './stats'

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not load T-shirt artwork'))
    img.src = src
  })
}

export async function exportMerchSpecPng(opts: {
  tee: TeeProduct
  profile: WrappedProfile
  finish: PrintFinish
  imprint: ImprintMode
  size: TeeSize
}): Promise<void> {
  const { tee, profile, finish, imprint, size } = opts
  const width = 1080
  const height = 1350
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const serial = editionSerial(profile, tee.dropCode)

  ctx.fillStyle = '#101214'
  ctx.fillRect(0, 0, width, height)

  ctx.strokeStyle = '#262a2e'
  ctx.lineWidth = 2
  ctx.strokeRect(36, 36, width - 72, height - 72)

  ctx.fillStyle = '#bcfa55'
  ctx.font = '600 20px "Space Grotesk Variable", sans-serif'
  ctx.fillText('BPCONNECT  ·  WRAPPED ATELIER CAPSULE 26', 72, 92)

  ctx.fillStyle = '#9aa1a7'
  ctx.font = '500 18px ui-monospace, monospace'
  ctx.textAlign = 'right'
  ctx.fillText(`EDITION 1/1  ·  ${serial}`, width - 72, 92)
  ctx.textAlign = 'left'

  const artX = 72
  const artY = 122
  const artSize = width - 144

  ctx.save()
  ctx.beginPath()
  ctx.roundRect(artX, artY, artSize, artSize, 18)
  ctx.clip()

  ctx.fillStyle = '#121417'
  ctx.fillRect(artX, artY, artSize, artSize)

  const img = await loadImage(tee.image)
  ctx.filter = finish.cssFilter
  ctx.drawImage(img, artX, artY, artSize, artSize)
  ctx.filter = 'none'

  if (finish.accentTint !== 'transparent') {
    ctx.globalCompositeOperation = 'screen'
    ctx.fillStyle = finish.accentTint
    ctx.fillRect(artX, artY, artSize, artSize)
    ctx.globalCompositeOperation = 'source-over'
  }

  if (imprint !== 'pure') {
    const tagW = imprint === 'backspec' ? 350 : 250
    const tagH = imprint === 'backspec' ? 128 : 88
    const tagX = artX + artSize - tagW - 34
    const tagY = artY + artSize - tagH - 34
    ctx.fillStyle = 'rgba(14, 16, 18, 0.86)'
    ctx.strokeStyle = 'rgba(188, 250, 85, 0.55)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.roundRect(tagX, tagY, tagW, tagH, 10)
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle = '#bcfa55'
    ctx.font = '700 15px ui-monospace, monospace'
    ctx.fillText(serial, tagX + 18, tagY + 28)

    ctx.fillStyle = '#f2f4f4'
    ctx.font = '600 17px "Space Grotesk Variable", sans-serif'
    ctx.fillText(
      `${profile.topStage.toUpperCase()}  ·  ${profile.topArtist.toUpperCase()}`.slice(0, 32),
      tagX + 18,
      tagY + 54,
    )

    if (imprint === 'backspec') {
      drawWaveform(
        ctx,
        profile.energyCurve,
        tagX + 18,
        tagY + 68,
        tagW - 36,
        34,
        profile.accentColor,
      )
      ctx.fillStyle = '#a0a6aa'
      ctx.font = '500 13px ui-monospace, monospace'
      ctx.fillText(
        `PEAK ${profile.peakEnergy}/100  ·  ${profile.musicMinutes} MIN LIVE  ·  SIZE ${size}`,
        tagX + 18,
        tagY + 116,
      )
    } else {
      ctx.fillStyle = '#a0a6aa'
      ctx.font = '500 14px ui-monospace, monospace'
      ctx.fillText(
        `PEAK ${profile.peakEnergy}/100  ·  ${profile.musicMinutes} MIN`,
        tagX + 18,
        tagY + 76,
      )
    }
  }
  ctx.restore()

  const footerTop = artY + artSize + 44
  ctx.fillStyle = '#f2f4f4'
  ctx.font = '700 38px "Space Grotesk Variable", sans-serif'
  ctx.fillText(tee.name.toUpperCase(), 72, footerTop)

  ctx.fillStyle = '#a0a6aa'
  ctx.font = '500 19px "Inter Variable", sans-serif'
  ctx.fillText(`${tee.garmentColor}  ·  ${finish.label}  ·  Size ${size}`, 72, footerTop + 32)

  drawWaveform(ctx, profile.energyCurve, width - 310, footerTop - 30, 238, 56, '#bcfa55')

  const colY = footerTop + 78
  const colW = (width - 144) / 3
  const cols = [
    {
      kicker: '01 · TOP STAGE & RANK',
      value: profile.topStage,
      sub: `${crowdRankLabel(profile.crowdPercentBehind)} · ${profile.topStageMinutes} min`,
    },
    {
      kicker: '02 · PEAK ENERGY PULSE',
      value: `${profile.peakEnergy} / 100`,
      sub: `${profile.energeticMinutes} active min · ${profile.peakWindow}`,
    },
    {
      kicker: '03 · ARCHETYPE & #1 SET',
      value: profile.topArtist,
      sub: `${profile.archetype} · ${profile.musicMinutes} min`,
    },
  ]

  cols.forEach((col, i) => {
    const x = 72 + i * colW
    ctx.strokeStyle = '#2b2e31'
    ctx.beginPath()
    ctx.moveTo(x, colY - 18)
    ctx.lineTo(x + colW - 24, colY - 18)
    ctx.stroke()

    ctx.fillStyle = '#bcfa55'
    ctx.font = '600 14px ui-monospace, monospace'
    ctx.fillText(col.kicker, x, colY + 6)

    ctx.fillStyle = '#f2f4f4'
    ctx.font = '700 24px "Space Grotesk Variable", sans-serif'
    ctx.fillText(col.value.slice(0, 22), x, colY + 38)

    ctx.fillStyle = '#a0a6aa'
    ctx.font = '400 16px "Inter Variable", sans-serif'
    ctx.fillText(col.sub.slice(0, 32), x, colY + 64)
  })

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) return
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${tee.id}-${serial.toLowerCase()}.png`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function drawWaveform(
  ctx: CanvasRenderingContext2D,
  curve: number[],
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
) {
  if (!curve.length) return
  const gap = 3
  const barW = Math.max(2, (w - gap * (curve.length - 1)) / curve.length)
  ctx.fillStyle = color
  curve.forEach((v, i) => {
    const bh = Math.max(4, (v / 100) * h)
    const bx = x + i * (barW + gap)
    const by = y + (h - bh)
    ctx.globalAlpha = 0.4 + (v / 100) * 0.6
    ctx.fillRect(bx, by, barW, bh)
  })
  ctx.globalAlpha = 1
}
