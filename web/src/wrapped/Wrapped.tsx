import { sampleEnergy, type Energy } from '@/energy/sample'
import { liveEnergy } from '@/energy/live'
import { Reveal } from '@/energy/Reveal'
import { VideoAction } from '@/energy/VideoAction'
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { timestampMs, type Timestamp } from '@bufbuild/protobuf/wkt'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { wrappedApi, message } from '@/api'
import type { GetWrappedResponse, SetSeen } from '@/gen/hackstage/v1/wrapped_pb'
import {
  crowdFigure,
  crowdLine,
  duration,
  guessOptions,
  match,
  musicMinutes,
  personality,
  ranked,
  short,
  topStage,
} from '@/wrapped/recap'
import { design } from '@/wrapped/mascot'
import { drawCard, shareCard, shareInvite } from '@/wrapped/card'
import { Contours, Tri, Mascot, RecordArt } from '@/wrapped/art'
import { featuredTeeFor } from '@/shop/catalog'
import { profileFromWrapped } from '@/shop/stats'

const SLIDE_MS = 6000
const shortcuts: Record<string, string> = {
  cover: 'Your story',
  energy: 'Your energy',
  peak: 'Peak moment',
  type: 'Festival type',
  friend: 'Friend match',
  share: 'Share poster',
  merch: 'Your merch',
}
const clock = (t?: Timestamp) =>
  t ? new Date(timestampMs(t)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

const recapQuery = (code: string) => ({
  queryKey: ['wrapped', code],
  queryFn: () => wrappedApi.getWrapped({ claimCode: code }),
  retry: false,
})

type Slide = { id: string; body: ReactNode; ms?: number; hold?: boolean }

// Wrapped also serves /wrapped/$code/energy, which fills the energy slides from the bracelet.
// That page stays separate because few bracelets may record enough energy.
export function Wrapped({ live = false }: { live?: boolean }) {
  const { code } = useParams({ strict: false }) as { code: string }
  const friendCode = (useSearch({ strict: false }) as { with?: string }).with
  const recap = useQuery(recapQuery(code))
  const friend = useQuery({
    ...recapQuery(friendCode ?? ''),
    enabled: !!friendCode && friendCode !== code,
  })
  return (
    <main className="wrapped">
      {recap.data ? (
        <Story
          d={recap.data}
          code={code}
          friend={friend.data}
          friendError={friend.error}
          live={live}
        />
      ) : (
        <div className="wStory">
          <Contours shift={0} />
          <div className="wSlide">
            <Big>{recap.error ? 'Not found' : 'Loading'}</Big>
            {recap.error && <p className="wLead">{message(recap.error)}</p>}
          </div>
        </div>
      )}
    </main>
  )
}

function Story(props: {
  d: GetWrappedResponse
  code: string
  friend?: GetWrappedResponse
  friendError: unknown
  live: boolean
}) {
  const energy = props.live ? liveEnergy(props.d) : sampleEnergy(props.code, props.d)
  useQuery(cardQuery(props.d, energy))
  const [guess, setGuess] = useState<string>()
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const held = useRef(0)
  const slides = buildSlides({
    ...props,
    energy,
    guess,
    setGuess,
    start: () => jump(1),
  })
  const last = slides.length - 1
  useEffect(() => {
    if (!energy) return
    const id = location.hash.slice(1)
    const target = slides.findIndex((s) => s.id === id)
    if (target >= 0) setIndex(target)
  }, [props.code])
  const jump = (i: number) => {
    if (slides[i]?.id === 'guess') setGuess(undefined)
    setIndex(Math.min(last, Math.max(0, i)))
    setPaused(false)
  }
  const go = (step: number) => jump(index + step)
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return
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
    onPointerCancel: () => setPaused(false),
    onClick: () => {
      if (Date.now() - held.current < 300) go(step)
    },
  })
  const slide = slides[Math.min(index, last)]
  useEffect(() => {
    if (slide.id !== 'guess' || !guess) return
    const timer = setTimeout(() => setIndex(index + 1), 650)
    return () => clearTimeout(timer)
  }, [slide.id, guess, index])
  const auto = !slide.hold && index < last && !still()
  return (
    <>
      <aside className="wrappedAside">
        <div className="wBrand">
          <Tri /> BPConnect
        </div>
        <h1>
          {props.d.festival}
          <br />
          <em>Wrapped</em>
        </h1>
        <nav aria-label="Story shortcuts">
          {slides.map((item, i) => {
            const label = shortcuts[item.id]
            return (
              label && (
                <button
                  key={item.id}
                  aria-current={
                    slide.id === item.id ||
                    (item.id === 'cover' &&
                      index < slides.findIndex((s) => s.id === (energy ? 'energy' : 'type')))
                  }
                  onClick={() => jump(i)}
                >
                  {label}
                  <span>↗</span>
                </button>
              )
            )
          })}
        </nav>
        {energy && !props.live && (
          <a className="wDemoLink" href="/live">
            Crowd map · Demo ↗
          </a>
        )}
        <div className="wScan">
          <img
            src={`/qr/${props.code}`}
            alt="QR code that opens this recap"
            width="100"
            height="100"
          />
          <p>
            Scan to open
            <br />
            on your phone
          </p>
        </div>
      </aside>
      <div
        className="wStory"
        data-scene={slide.id}
        style={{ '--type': design(personality(props.d).name).color } as React.CSSProperties}
      >
        <Contours shift={index} />
        <div className="wStamp">
          <span>
            {props.d.festival}
            {energy && (props.live ? ' · Energy beta' : ' · Demo')}
          </span>
          <span>
            {String(index + 1).padStart(2, '0')} / {slides.length}
          </span>
        </div>
        <div className="wBars" aria-hidden="true">
          {slides.map((s, i) => (
            <span key={s.id}>
              <i
                className={
                  i < index || (i === index && !auto) ? 'wDone' : i === index && auto ? 'wRun' : ''
                }
                style={{
                  animationPlayState: paused ? 'paused' : 'running',
                  animationDuration: `${s.ms ?? SLIDE_MS}ms`,
                }}
                onAnimationEnd={() => go(1)}
              />
            </span>
          ))}
        </div>
        {index > 0 && <button className="wTap wBack" aria-label="Previous slide" {...tap(-1)} />}
        {index < last && <button className="wTap wNext" aria-label="Next slide" {...tap(1)} />}
        <div className="wSlide" key={slide.id} aria-live="polite">
          {slide.body}
        </div>
        {index === last && (
          <button
            className="wGhost wAgain"
            onClick={() => {
              setGuess(undefined)
              jump(0)
            }}
          >
            Watch again
          </button>
        )}
      </div>
    </>
  )
}

function Line({
  children,
  at = 0,
  className = '',
}: {
  children: ReactNode
  at?: number
  className?: string
}) {
  return (
    <span className={'wLine ' + className}>
      <span style={{ animationDelay: `${at * 90}ms` }}>{children}</span>
    </span>
  )
}
const Big = ({ children, at = 1, neon }: { children: ReactNode; at?: number; neon?: boolean }) => (
  <h2 className={'wBig' + (neon ? ' wNeon' : '')}>
    <Line at={at}>{children}</Line>
  </h2>
)
const Kicker = ({ children }: { children: ReactNode }) => (
  <p className="wKicker">
    <Line>
      <Tri /> {children}
    </Line>
  </p>
)
const Rise = ({
  children,
  at = 2,
  className = '',
}: {
  children: ReactNode
  at?: number
  className?: string
}) => (
  <div className={'wRise ' + className} style={{ animationDelay: `${at * 90}ms` }}>
    {children}
  </div>
)

function CountUp({ to, format }: { to: number; format: (n: number) => string }) {
  const [n, setN] = useState(still() ? to : 0)
  useEffect(() => {
    if (still()) return
    const start = performance.now()
    let frame = 0
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 1500)
      setN(Math.round(to * (1 - (1 - t) ** 4)))
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [to])
  return <>{format(n)}</>
}

function Countdown() {
  const [n, setN] = useState(still() ? 0 : 3)
  useEffect(() => {
    if (n === 0) return
    const t = setTimeout(() => setN(n - 1), 800)
    return () => clearTimeout(t)
  }, [n])
  return (
    <div className="wCountdown">
      <span key={n} className={n ? 'wTick' : 'wTick wGo'}>
        {n || <Tri size={120} />}
      </span>
    </div>
  )
}

function Marquee({ names }: { names: string[] }) {
  const rows = [0, 3, 1, 4, 2].map((shift) =>
    names.slice(shift % names.length).concat(names.slice(0, shift % names.length)),
  )
  return (
    <div className="wMarquee" aria-hidden="true">
      {rows.map((row, r) => (
        <div key={r} className={r % 2 ? 'wRow wLeft' : 'wRow'}>
          {[0, 1].map((copy) => (
            <span key={copy}>
              {row.map((name, i) => (
                <b key={i} className={r % 2 ? 'wOutline' : ''}>
                  {name.toUpperCase()} <Tri size={22} />{' '}
                </b>
              ))}
            </span>
          ))}
        </div>
      ))}
    </div>
  )
}

function TopThree({ sets }: { sets: SetSeen[] }) {
  const [open, setOpen] = useState<number>()
  return (
    <ol className="wTop">
      {sets.map((s, i) => (
        <li
          key={s.artist + i}
          className="wRise"
          style={{ animationDelay: `${[100, 190, 250][i]}ms` }}
        >
          <button aria-expanded={open === i} onClick={() => setOpen(open === i ? undefined : i)}>
            <b>{i + 1}</b>
            <span>
              <strong>{s.artist}</strong>
              <em>
                {s.stage} · {s.minutes} min
              </em>
            </span>
            <i className={open === i ? 'wEq wPlaying' : 'wEq'} aria-hidden="true">
              <u />
              <u />
              <u />
            </i>
          </button>
          {open === i &&
            (s.spotifyArtistId ? (
              <iframe
                title={`${s.artist} on Spotify`}
                src={`https://open.spotify.com/embed/artist/${s.spotifyArtistId}?theme=0`}
                height="152"
                loading="lazy"
                allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              />
            ) : (
              <a
                className="wGhost"
                href={`https://open.spotify.com/search/${encodeURIComponent(s.artist)}`}
                target="_blank"
                rel="noreferrer"
              >
                Open {s.artist} in Spotify
              </a>
            ))}
        </li>
      ))}
    </ol>
  )
}

function FriendSlide(props: {
  d: GetWrappedResponse
  code: string
  friend?: GetWrappedResponse
  friendError: unknown
}) {
  const navigate = useNavigate()
  const [status, setStatus] = useState('')
  const invite = `${location.origin}/wrapped?with=${props.code}`
  if (props.friend) {
    const m = match(props.d, props.friend)
    return (
      <>
        <div className="wTwins">
          <Mascot name={personality(props.d).name} />
          <Mascot name={personality(props.friend).name} />
        </div>
        <Kicker>Festival match</Kicker>
        <Big neon>
          <CountUp to={m.percent} format={(n) => `${n}%`} />
        </Big>
        <Rise>
          <p className="wLead">
            {m.shared.length
              ? `You both caught ${m.shared.length} ${m.shared.length === 1 ? 'set' : 'sets'}:`
              : 'Different festivals, same bracelet tech. You never caught the same set.'}
          </p>
          <ul className="wShared">
            {m.shared.slice(0, 4).map((s) => (
              <li key={s.artist + s.stage}>
                <Tri size={12} /> {s.artist}
              </li>
            ))}
          </ul>
        </Rise>
      </>
    )
  }
  return (
    <>
      <Kicker>Connect with a friend</Kicker>
      <div className="wTwins">
        <Mascot name={personality(props.d).name} />
        <Mascot name="The social one" />
      </div>
      <Big>Festival twins?</Big>
      <Rise>
        <p className="wLead">
          Send your friend the link. They add the code on their bracelet and you both see your
          match.
        </p>
      </Rise>
      <Rise at={3} className="wActions">
        <button
          className="wPill"
          onClick={async () => setStatus(await shareInvite(invite, props.d.festival))}
        >
          Invite a friend
        </button>
        <form
          className="wCode"
          onSubmit={(e) => {
            e.preventDefault()
            const value = String(new FormData(e.currentTarget).get('friend')).trim().toUpperCase()
            navigate({
              to: '/wrapped/$code',
              params: { code: props.code },
              search: { with: value },
            })
          }}
        >
          <label htmlFor="friend-code">Have their code?</label>
          <input
            id="friend-code"
            name="friend"
            required
            maxLength={10}
            placeholder="Code"
            autoComplete="off"
          />
          <button className="wGhost">Compare</button>
        </form>
        {(status || !!props.friendError) && (
          <p role="status" className="wNote">
            {status || message(props.friendError)}
          </p>
        )}
      </Rise>
    </>
  )
}

// cardQuery starts drawing when the story opens. A phone needs a few seconds to encode the image.
const cardQuery = (d: GetWrappedResponse, energy?: Energy) => ({
  queryKey: [
    'wrappedCard',
    energy,
    d.festival,
    d.totalMinutes,
    d.zones,
    d.crowd,
    d.sets.map((s) => [s.artist, s.minutes]),
  ],
  queryFn: async () => {
    const blob = await drawCard(d, energy)
    return { blob, url: URL.createObjectURL(blob) }
  },
  staleTime: Infinity,
})

function ShareSlide({ d, energy }: { d: GetWrappedResponse; energy?: Energy }) {
  const card = useQuery(cardQuery(d, energy))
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
        <p className="wLead">{card.error ? message(card.error) : 'Drawing your card'}</p>
      )}
      <button
        className="wPill"
        disabled={!card.data}
        onClick={() => card.data && shareCard(card.data.blob, d.festival)}
      >
        Share poster ↗
      </button>
      {card.data && <VideoAction d={d} energy={energy} poster={card.data.blob} />}
    </div>
  )
}

function MerchSlide({ d, code }: { d: GetWrappedResponse; code: string }) {
  const tee = featuredTeeFor(profileFromWrapped(code, d))
  return (
    <div className="wMerch">
      <Kicker>One more thing</Kicker>
      <Big neon>Wear your festival</Big>
      <Rise className="wMerchTee">
        <img src={tee.image} alt={`${tee.name} tee printed with your Wrapped stats`} />
        <p>
          <b>{tee.name}</b>
          <span>
            Made for {personality(d).name.toLowerCase()} · €{tee.price}
          </span>
        </p>
      </Rise>
      <Rise at={4}>
        <Link className="wPill" to="/wrapped/$code/shop" params={{ code }}>
          Buy my merch <span>↗</span>
        </Link>
      </Rise>
    </div>
  )
}

function buildSlides(p: {
  d: GetWrappedResponse
  code: string
  friend?: GetWrappedResponse
  friendError: unknown
  energy?: Energy
  guess?: string
  start: () => void
  setGuess: (stage: string) => void
}): Slide[] {
  const { d } = p
  const stage = topStage(d)
  const type = personality(d)
  const top = ranked(d)
  const longest = top[0]
  const music = musicMinutes(d)
  const names = [...new Set(d.night.filter((s) => s.minutes >= 5).map((s) => s.artist))]
  const night = d.night.filter((s) => s.minutes >= 5).slice(0, 9)
  const tallest = Math.max(1, ...night.map((s) => s.minutes))
  const options = guessOptions(d)
  const slides: Slide[] = [
    {
      id: 'cover',
      hold: true,
      body: (
        <div className="wCover">
          <h2>
            Festival
            <br />
            <em>Wrapped</em>
          </h2>
          <RecordArt />
          <button className="wPill" onClick={p.start}>
            Play my story <span>↗</span>
          </button>
        </div>
      ),
    },
    {
      id: 'countdown',
      ms: 3400,
      body: (
        <>
          <Kicker>Get ready</Kicker>
          <Countdown />
          <Rise at={4} className="wFoot">
            <p className="wLead">Your festival. Unwrapped.</p>
          </Rise>
        </>
      ),
    },
  ]
  if (names.length)
    slides.push({
      id: 'marquee',
      ms: 4500,
      body: (
        <>
          <Marquee names={names} />
          <div className="wFoot">
            <Big at={2}>{names.length} artists.</Big>
            <Big at={3} neon>
              One bracelet.
            </Big>
          </div>
        </>
      ),
    })
  slides.push(
    {
      id: 'teaser',
      body: (
        <>
          <div className="wWave" aria-hidden="true">
            {Array.from({ length: 96 }, (_, i) => (
              <i
                key={i}
                style={{
                  transform: `rotate(${i * 3.75}deg)`,
                  height: `${4 + 12 * Math.abs(Math.sin(i * music + 1) * Math.cos(i * 0.2))}cqw`,
                }}
              />
            ))}
          </div>
          <Kicker>Your soundtrack</Kicker>
          <Big neon>
            <CountUp to={music} format={String} />
          </Big>
          <Rise>
            <p className="wLead wUpper">minutes of live music.</p>
          </Rise>
          <Rise at={4} className="wFoot">
            <p className="wNote">From the first beat to the last encore.</p>
          </Rise>
        </>
      ),
    },
    {
      id: 'time',
      body: (
        <>
          <Kicker>You spent</Kicker>
          <Big>
            <CountUp to={d.totalMinutes} format={short} />
          </Big>
          <Rise>
            <p className="wLead">Here's where your time at {d.festival} went.</p>
          </Rise>
          <Rise at={3}>
            <ul className="wZones">
              {d.zones.slice(0, 4).map((z) => (
                <li key={z.name}>
                  <span>{z.name}</span>
                  <b>{short(z.minutes)}</b>
                  <i style={{ width: `${(z.minutes / d.zones[0].minutes) * 100}%` }} />
                </li>
              ))}
            </ul>
          </Rise>
        </>
      ),
    },
  )
  if (stage && options.length > 1)
    slides.push({
      id: 'guess',
      hold: !p.guess,
      body: (
        <>
          <Kicker>Pop quiz</Kicker>
          <Big>Guess your top stage</Big>
          <Rise className="wChoices">
            {options.map((name) => (
              <button
                key={name}
                className={p.guess ? (name === stage.name ? 'wPill' : 'wGhost wFaded') : 'wGhost'}
                disabled={!!p.guess}
                onClick={() => p.setGuess(name)}
              >
                {name}
              </button>
            ))}
          </Rise>
        </>
      ),
    })
  if (stage)
    slides.push({
      id: 'stage',
      body: (
        <>
          <Kicker>
            {!p.guess
              ? 'Your top stage'
              : p.guess === stage.name
                ? 'You knew it'
                : `Not ${p.guess}. It was`}
          </Kicker>
          <Big neon>{stage.name}</Big>
          <Rise>
            <p className="wLead">{duration(stage.minutes)} in front of it.</p>
          </Rise>
          {d.crowd && (
            <Rise at={4} className="wFoot wCrowd">
              <strong>{crowdFigure(d.crowd.percentBehind)}</strong>
              <p>{crowdLine(d.crowd.percentBehind, d.crowd.zone, 'you')}</p>
            </Rise>
          )}
        </>
      ),
    })
  if (top.length)
    slides.push({
      id: 'top',
      hold: true,
      body: (
        <>
          <Kicker>Your top {Math.min(3, top.length)}</Kicker>
          <Big>Press play</Big>
          <TopThree sets={top.slice(0, 3)} />
        </>
      ),
    })
  if (longest) {
    const length = Math.round(
      (timestampMs(longest.endsAt!) - timestampMs(longest.startsAt!)) / 60000,
    )
    slides.push({
      id: 'longest',
      body: (
        <>
          <Kicker>The set you didn't leave</Kicker>
          <Big>{longest.artist}</Big>
          <Rise>
            <p className="wLead">
              {longest.minutes} of {length} minutes at {longest.stage}, from{' '}
              {clock(longest.startsAt)}.
            </p>
          </Rise>
          <Rise at={3}>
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
      ms: Math.max(6000, night.length * 1200),
      body: (
        <>
          <Kicker>Your festival, set by set</Kicker>
          <ol className="wNight">
            {night.map((s, i) => (
              <li
                key={s.artist + i}
                className="wRise"
                style={{ animationDelay: `${80 + Math.sqrt(i) * 100}ms` }}
              >
                <span className="wClock">{clock(s.startsAt)}</span>
                <i
                  className={s.stage === stage?.name ? 'wHot' : ''}
                  style={{ width: `${18 + (s.minutes / tallest) * 82}%` }}
                />
                <span className="wWho">
                  <b>{s.artist}</b> {s.stage}
                </span>
              </li>
            ))}
          </ol>
        </>
      ),
    })
  if (p.energy)
    slides.push(
      { id: 'energy', ms: 6500, body: <Reveal energy={p.energy} peak={false} /> },
      { id: 'peak', ms: 7500, body: <Reveal energy={p.energy} peak /> },
    )
  slides.push(
    {
      id: 'type',
      ms: 8000,
      body: (
        <>
          <Kicker>Your festival type</Kicker>
          <Mascot name={type.name} />
          <Big at={4} neon>
            {type.name.replace('front-row', 'front‑row')}
          </Big>
          <Rise>
            <p className="wLead">{type.why}</p>
          </Rise>
        </>
      ),
    },
    { id: 'friend', hold: !p.friend, body: <FriendSlide {...p} /> },
    { id: 'share', body: <ShareSlide d={d} energy={p.energy} /> },
    { id: 'merch', hold: true, body: <MerchSlide d={d} code={p.code} /> },
  )
  return slides
}
