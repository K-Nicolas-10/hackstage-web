import encoderUrl from 'h264-mp4-encoder/embuild/dist/h264-mp4-encoder.web.js?url'
import type { GetWrappedResponse } from '@/gen/hackstage/v1/wrapped_pb'
import { neon, personality, short, topStage, ranked } from '@/wrapped/recap'
import { paintMascot, design } from '@/wrapped/mascot'
import type { Energy } from './sample'

declare global {
  interface Window {
    HME?: typeof import('h264-mp4-encoder')
  }
}

async function loadEncoder() {
  if (!window.HME)
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script')
      script.src = encoderUrl
      script.onload = () => resolve()
      script.onerror = reject
      document.head.append(script)
    })
  return window.HME!.createH264MP4Encoder()
}

const width = 540,
  height = 960,
  fps = 24
export async function encode(
  d: GetWrappedResponse,
  e: Energy | undefined,
  poster: Blob,
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const name = personality(d).name
  const { color } = design(name)

  const artist = ranked(d)[0]?.artist
  const stage = topStage(d)?.name
  const ink = '#111015',
    paper = '#fff9e9',
    purple = '#b89aff'
  const text = (s: string, y: number, size: number, fill = paper) => {
    ctx.fillStyle = fill
    ctx.font = '400 ' + size + 'px Anton'
    ctx.textAlign = 'center'
    ctx.fillText(s.toUpperCase(), 270, y, 474)
  }
  signal.throwIfAborted()
  const encoder = await loadEncoder()
  let card: ImageBitmap | undefined
  try {
    card = await createImageBitmap(poster)
    encoder.width = width
    encoder.height = height
    encoder.frameRate = fps
    encoder.quantizationParameter = 24
    encoder.initialize()
    for (let i = 0; i < 15 * fps; i++) {
      signal.throwIfAborted()
      const time = i / fps
      const scene = Math.floor(time / 3)
      const t = time % 3
      const enter = 1 - Math.pow(1 - Math.min(1, t * 2), 4)
      ctx.fillStyle = ink
      ctx.fillRect(0, 0, width, height)
      ctx.save()
      if (scene === 4) {
        ctx.drawImage(card, 0, 0, width, height)
      } else {
        ctx.strokeStyle = scene === 2 ? '#ff704e66' : '#b89aff66'
        ctx.lineWidth = 2
        for (let r = 0; r < 17; r++) {
          ctx.beginPath()
          ctx.ellipse(270, 475, 190 + 25 * r, 110 + 22 * r, time * 0.26 + r * 0.05, 0, 2 * Math.PI)
          ctx.stroke()
        }
        text(d.festival, 105, 46)
        text('Festival Wrapped', 150, 27, neon)
        ctx.translate(0, (1 - enter) * 110)
        if (scene === 0 || scene === 3) {
          ctx.save()
          ctx.translate(270, 435)
          ctx.rotate(Math.sin(t * 3) * 0.12)
          const size = 0.6 + enter * 0.17 + 0.025 * Math.sin(t * 6)
          ctx.scale(size, size)
          ctx.translate(-300, -300)
          paintMascot(ctx, name)
          ctx.restore()
          ctx.translate(270, 720)
          ctx.rotate(-0.07)
          ctx.translate(-270, -720)
          ctx.fillStyle = color
          ctx.fillRect(-40, 660, 620, 130)
          text(scene === 0 ? short(d.totalMinutes) + ' on site' : name, 754, 80, ink)
        } else {
          text(
            scene === 1
              ? e
                ? 'Active minutes'
                : 'Top stage'
              : e
                ? 'Peak 30 minutes'
                : 'My lineup',
            290,
            50,
            purple,
          )
          text(
            scene === 1
              ? e
                ? String(Math.round(e.active * enter))
                : (stage ?? 'Exploring')
              : e
                ? e.peak + '/100'
                : (artist ?? d.festival),
            483,
            165,
            neon,
          )
          const bars = e?.levels ?? d.night.map((s) => s.minutes)
          bars.forEach((v, j) => {
            ctx.fillStyle =
              e && j >= e.start && j < e.start + 6 ? neon : scene === 1 ? purple : '#ff704e'
            const h = Math.min(100, v) * 1.6 * enter * (0.93 + 0.07 * Math.sin(t * 7 + j))
            ctx.fillRect(
              35 + (j * 470) / bars.length,
              690 - h,
              Math.max(1, 470 / bars.length - 1.6),
              h,
            )
          })
          text(
            scene === 1
              ? e
                ? 'Minutes in motion'
                : 'My festival'
              : (e?.artist ?? e?.stage ?? stage ?? 'Festival Wrapped'),
            786,
            62,
          )
          text(
            scene === 2 && e ? e.window + '  /  ' + e.stage : short(d.totalMinutes) + ' on site',
            849,
            34,
            neon,
          )
        }
      }
      ctx.restore()
      if (t < 0.22 && scene > 0) {
        ctx.fillStyle = scene % 2 ? purple : neon
        ctx.fillRect((width * t) / 0.22, 0, width, height)
      }
      encoder.addFrameRgba(ctx.getImageData(0, 0, width, height).data)
      if (i % 4 === 0) {
        progress(Math.floor((i * 100) / (15 * fps)))
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
    encoder.finalize()
    return new Blob([new Uint8Array(encoder.FS.readFile(encoder.outputFilename))], {
      type: 'video/mp4',
    })
  } finally {
    card?.close()
    encoder.delete()
  }
}
