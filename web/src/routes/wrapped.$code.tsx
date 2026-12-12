import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { timestampMs, type Timestamp } from '@bufbuild/protobuf/wkt'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { wrappedApi, message } from '@/api'
import type { GetWrappedResponse } from '@/gen/hackstage/v1/wrapped_pb'
import {
  colors,
  crowdFigure,
  crowdLine,
  duration,
  personality,
  stageHues,
  topStage,
} from '@/wrapped/recap'
import { drawCard, shareCard } from '@/wrapped/card'

export const Route = createFileRoute('/wrapped/$code')({ component: Wrapped })

const SLIDE_MS = 6500
const clock = (t?: Timestamp) =>
  t ? new Date(timestampMs(t)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

type Slide = { id: string; color: keyof typeof colors; body: ReactNode }

function Wrapped() {
  const { code } = Route.useParams()
  const recap = useQuery({
    queryKey: ['wrapped', code],
    queryFn: () => wrappedApi.getWrapped({ claimCode: code }),
    retry: false,
  })
  return (
    <main className="wrapped">
      <aside className="wrappedAside">
        <img src={`/qr/${code}`} alt="QR code that opens this recap" width="168" height="168" />
        <h1>Open it on your phone</h1>
        <p>Scan the code, then share the last slide to your story.</p>
      </aside>
      {recap.data ? (
        <Story d={recap.data} />
      ) : (
        <div className="wStory" style={paint('night')}>
          <div className="wSlide">
            <h2 className="wHuge">{recap.error ? 'Not found' : 'Loading…'}</h2>
            {recap.error && <p>{message(recap.error)}</p>}
          </div>
        </div>
      )}
    </main>
  )
}

function paint(color: keyof typeof colors) {
  const c = colors[color]
  return { '--bg': c.bg, '--ink': c.ink } as React.CSSProperties
}

function Story({ d }: { d: GetWrappedResponse }) {
  const slides = buildSlides(d)
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const held = useRef(0)
  const last = slides.length - 1
  const go = (step: number) => setIndex((i) => Math.min(last, Math.max(0, i + step)))
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1)
      if (e.key === 'ArrowLeft') go(-1)
    }
    addEventListener('keydown', keys)
    return () => removeEventListener('keydown', keys)
  })
  const tap = (step: number) => ({
    onPointerDown: () => {
      held.current = Date.now()
      setPaused(true)
    },
    onPointerUp: () => setPaused(false),
    onPointerLeave: () => setPaused(false),
    onClick: () => {
      if (Date.now() - held.current < 300) go(step)
    },
  })
  const slide = slides[index]
  return (
    <div className="wStory" style={paint(slide.color)}>
      <div className="wBars" aria-hidden="true">
        {slides.map((s, i) => (
          <span key={s.id}>
            <i
              className={i < index ? 'wDone' : i === index && i < last && !still() ? 'wRun' : ''}
              style={{
                animationPlayState: paused ? 'paused' : 'running',
                animationDuration: `${SLIDE_MS}ms`,
              }}
              onAnimationEnd={() => go(1)}
            />
          </span>
        ))}
      </div>
      <div className="wSlide" key={slide.id} aria-live="polite">
        {slide.body}
      </div>
      {index > 0 && <button className="wTap wBack" aria-label="Previous slide" {...tap(-1)} />}
      {index < last && <button className="wTap wNext" aria-label="Next slide" {...tap(1)} />}
      {index === last && (
        <button className="wReplay" onClick={() => setIndex(0)}>
          Watch again
        </button>
      )}
    </div>
  )
}

function Rise({
  at = 0,
  children,
  className,
}: {
  at?: number
  children: ReactNode
  className?: string
}) {
  return (
    <div className={'wRise ' + (className ?? '')} style={{ animationDelay: `${at * 90}ms` }}>
      {children}
    </div>
  )
}

function CountUp({ to }: { to: number }) {
  const [n, setN] = useState(still() ? to : 0)
  useEffect(() => {
    if (still()) return
    const start = performance.now()
    let frame = 0
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 1400)
      setN(Math.round(to * (1 - (1 - t) ** 3)))
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [to])
  return <>{duration(n)}</>
}

function buildSlides(d: GetWrappedResponse): Slide[] {
  const stage = topStage(d)
  const type = personality(d)
  const poster = [...d.sets].sort((a, b) => b.minutes - a.minutes).slice(0, 6)
  const most = Math.max(1, ...poster.map((s) => s.minutes))
  const longest = poster[0]
  const stagesVisited = d.zones.filter((z) => z.kind === 'stage').length
  const night = d.night.filter((s) => s.minutes >= 5).slice(0, 9)
  const hues = new Map<string, string>()
  for (const s of night)
    if (!hues.has(s.stage)) hues.set(s.stage, stageHues[hues.size % stageHues.length])
  const tallest = Math.max(1, ...night.map((s) => s.minutes))
  const slides: Slide[] = [
    {
      id: 'intro',
      color: 'lime',
      body: (
        <>
          <Rise>
            <p className="wKicker">{d.festival}</p>
          </Rise>
          <Rise at={1}>
            <h2 className="wHuge">Your festival, wrapped</h2>
          </Rise>
          <Rise at={2} className="wFoot">
            <p>Your bracelet kept count. Tap to see it.</p>
          </Rise>
        </>
      ),
    },
    {
      id: 'time',
      color: 'pink',
      body: (
        <>
          <Rise>
            <p className="wKicker">You spent</p>
          </Rise>
          <Rise at={1}>
            <h2 className="wHuge">
              <CountUp to={d.totalMinutes} />
            </h2>
          </Rise>
          <Rise at={2}>
            <p className="wLead">
              at {d.festival}, across {stagesVisited} {stagesVisited === 1 ? 'stage' : 'stages'} and{' '}
              {d.sets.length} full {d.sets.length === 1 ? 'set' : 'sets'}.
            </p>
          </Rise>
        </>
      ),
    },
  ]
  if (stage)
    slides.push({
      id: 'stage',
      color: 'blue',
      body: (
        <>
          <Rise>
            <p className="wKicker">Your stage was</p>
          </Rise>
          <Rise at={1}>
            <h2 className="wHuge">{stage.name}</h2>
          </Rise>
          <Rise at={2}>
            <p className="wLead">{duration(stage.minutes)} in front of it.</p>
          </Rise>
          {d.crowd && (
            <Rise at={3} className="wFoot wCrowd">
              <strong>{crowdFigure(d.crowd.percentBehind)}</strong>
              <p>{crowdLine(d.crowd.percentBehind, d.crowd.zone, 'you')}</p>
            </Rise>
          )}
        </>
      ),
    })
  if (poster.length)
    slides.push({
      id: 'lineup',
      color: 'orange',
      body: (
        <>
          <Rise>
            <p className="wKicker">Your lineup</p>
          </Rise>
          <ol className="wPoster">
            {poster.map((s, i) => (
              <li
                key={s.artist + i}
                className="wRise"
                style={
                  {
                    animationDelay: `${90 + i * 90}ms`,
                    '--weight': s.minutes / most,
                  } as React.CSSProperties
                }
              >
                <h2>{s.artist}</h2>
                <span>
                  {s.stage} · {s.minutes} min
                </span>
              </li>
            ))}
          </ol>
        </>
      ),
    })
  if (longest) {
    const length = Math.round(
      (timestampMs(longest.endsAt!) - timestampMs(longest.startsAt!)) / 60000,
    )
    slides.push({
      id: 'longest',
      color: 'sand',
      body: (
        <>
          <Rise>
            <p className="wKicker">The set you didn't leave</p>
          </Rise>
          <Rise at={1}>
            <h2 className="wHuge">{longest.artist}</h2>
          </Rise>
          <Rise at={2}>
            <p className="wLead">
              {longest.minutes} of {length} minutes at {longest.stage}, from{' '}
              {clock(longest.startsAt)}.
            </p>
          </Rise>
          <Rise at={3} className="wFoot">
            <div className="wMeter">
              <i style={{ width: `${Math.min(100, (longest.minutes / length) * 100)}%` }} />
            </div>
          </Rise>
        </>
      ),
    })
  }
  if (night.length > 1)
    slides.push({
      id: 'night',
      color: 'night',
      body: (
        <>
          <Rise>
            <p className="wKicker">Your festival, set by set</p>
          </Rise>
          <ol className="wTimeline">
            {night.map((s, i) => (
              <li
                key={s.artist + i}
                className="wRise"
                style={{ animationDelay: `${90 + i * 70}ms` }}
              >
                <span className="wClock">{clock(s.startsAt)}</span>
                <i
                  style={{
                    background: hues.get(s.stage),
                    width: `${20 + (s.minutes / tallest) * 80}%`,
                  }}
                />
                <span>
                  <b>{s.artist}</b> {s.stage}
                </span>
              </li>
            ))}
          </ol>
        </>
      ),
    })
  slides.push(
    {
      id: 'type',
      color: 'pink',
      body: (
        <>
          <Rise>
            <p className="wKicker">Your festival type</p>
          </Rise>
          <Rise at={1}>
            <h2 className="wHuge">{type.name}</h2>
          </Rise>
          <Rise at={2}>
            <p className="wLead">{type.why}</p>
          </Rise>
        </>
      ),
    },
    { id: 'share', color: 'night', body: <ShareSlide d={d} /> },
  )
  return slides
}

function ShareSlide({ d }: { d: GetWrappedResponse }) {
  const card = useQuery({
    queryKey: ['wrappedCard', d.totalMinutes, d.sets.length, d.festival],
    queryFn: async () => {
      const blob = await drawCard(d)
      return { blob, url: URL.createObjectURL(blob) }
    },
    staleTime: Infinity,
  })
  return (
    <div className="wShare">
      <h2 className="sr-only">Your share card</h2>
      {card.data ? (
        <img
          className="wRise"
          src={card.data.url}
          alt={`${d.festival} Wrapped: ${duration(d.totalMinutes)} on site`}
        />
      ) : (
        <p>{card.error ? message(card.error) : 'Drawing your card…'}</p>
      )}
      <button
        className="wShareButton"
        disabled={!card.data}
        onClick={() => card.data && shareCard(card.data.blob, d.festival)}
      >
        Share to your story
      </button>
    </div>
  )
}
