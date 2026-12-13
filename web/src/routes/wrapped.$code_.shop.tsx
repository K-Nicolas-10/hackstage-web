import '@fontsource/anton'
import '@fontsource-variable/montserrat'
import '@/shop/merch.css'
import { useQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { message, wrappedApi } from '@/api'
import { notify } from '@/feedback'
import { BagDrawer, type CartEntry } from '@/shop/BagDrawer'
import {
  CATALOG,
  SIZES,
  featuredTeeFor,
  isMatched,
  type TeeProduct,
  type TeeSize,
} from '@/shop/catalog'
import { crowdRankLabel, profileFromWrapped, type WrappedProfile } from '@/shop/stats'
import { Tri } from '@/wrapped/art'
import { duration } from '@/wrapped/recap'
import type { GetWrappedResponse } from '@/gen/hackstage/v1/wrapped_pb'
import { drawRoad, roadStops } from '@/shop/road'

// The shop lives under Wrapped so attendees reach it from the end of their story without signing in.
export const Route = createFileRoute('/wrapped/$code_/shop')({ component: Shop })

const ROAD_PRICE = 12

function Shop() {
  const { code } = Route.useParams()
  const recap = useQuery({
    queryKey: ['wrapped', code],
    queryFn: () => wrappedApi.getWrapped({ claimCode: code }),
    retry: false,
  })
  useEffect(() => {
    document.title = 'Merch · Wrapped'
  }, [])
  return (
    <main className="merch">
      <div className="mTop">
        <Link className="mBack" to="/wrapped/$code" params={{ code }}>
          ← Back to my Wrapped
        </Link>
        <span className="mBrand">
          <Tri /> BPConnect
        </span>
      </div>
      {recap.data ? (
        <Store d={recap.data} profile={profileFromWrapped(code, recap.data)} />
      ) : (
        <p className="mWait">{recap.error ? message(recap.error) : 'Loading your merch'}</p>
      )}
    </main>
  )
}

function Store({ d, profile }: { d: GetWrappedResponse; profile: WrappedProfile }) {
  const [featured, setFeatured] = useState<TeeProduct>(() => featuredTeeFor(profile))
  const [size, setSize] = useState<TeeSize>('M')
  const [cart, setCart] = useState<CartEntry[]>([])
  const [bagOpen, setBagOpen] = useState(false)
  const featureRef = useRef<HTMLElement>(null)
  const bagCount = cart.reduce((sum, item) => sum + item.qty, 0)

  const road = useQuery({
    queryKey: ['roadPoster', profile.code, d.night.length],
    queryFn: async () => {
      const blob = await drawRoad(d)
      return { blob, url: URL.createObjectURL(blob) }
    },
    staleTime: Infinity,
  })
  const stops = roadStops(d)
  const poster: TeeProduct | undefined = road.data && {
    id: 'road-poster',
    name: 'Your Road',
    line: 'Your night, stage by stage',
    price: ROAD_PRICE,
    color: profile.accentColor,
    image: road.data.url,
    matchedArchetypes: [],
    back: () => 'A3 poster print',
  }

  function add(tee: TeeProduct, chosen: string = size) {
    const key = `${tee.id}:${chosen}`
    setCart((prev) =>
      prev.some((i) => i.key === key)
        ? prev.map((i) => (i.key === key ? { ...i, qty: i.qty + 1 } : i))
        : [...prev, { key, tee, size: chosen, back: tee.back(profile), qty: 1 }],
    )
    notify(`${tee.name} (${chosen}) is in your bag`)
  }

  function savePoster() {
    if (!road.data) return
    const link = document.createElement('a')
    link.href = road.data.url
    link.download = `${profile.festival} - your road.png`
    link.click()
  }

  function pick(tee: TeeProduct) {
    setFeatured(tee)
    featureRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const stats = [
    {
      label: 'Top stage',
      value: profile.topStage,
      note: `${duration(profile.topStageMinutes)} · ${crowdRankLabel(profile.crowdPercentBehind)}`,
      color: '#c1ff36',
    },
    {
      label: 'Peak energy',
      value: `${profile.peakEnergy}`,
      note: profile.peakWindow,
      color: '#b89aff',
    },
    {
      label: 'Most played',
      value: profile.topArtist,
      note: `${profile.musicMinutes} min of live music`,
      color: '#ff704e',
    },
  ]

  return (
    <>
      <button type="button" className="mBagBtn" onClick={() => setBagOpen(true)}>
        Bag <span>{bagCount}</span>
      </button>

      <section className="mHero">
        <p className="mKicker">
          <Tri /> {profile.festival} Wrapped · Merch
        </p>
        <h1>
          Wear your
          <br />
          <em>festival</em>
        </h1>
        <p className="mLead">
          Tees with your own festival printed on the back. Made once, for you. Tee artwork is
          AI-generated.
        </p>
      </section>

      <section className="mStats" aria-label="Your stats">
        {stats.map((s) => (
          <div key={s.label} className="mStat" style={{ '--c': s.color } as CSSProperties}>
            <span>{s.label}</span>
            <b>{s.value}</b>
            <small>{s.note}</small>
          </div>
        ))}
      </section>

      <section
        ref={featureRef}
        className="mFeature"
        style={{ '--c': featured.color } as CSSProperties}
        aria-label="Your tee"
      >
        <div className="mFeatureArt">
          <img key={featured.id} src={featured.image} alt={`${featured.name} tee`} />
        </div>
        <div className="mFeatureBody">
          <p className="mKicker">
            {isMatched(featured, profile)
              ? `Made for ${profile.archetype.toLowerCase()}`
              : 'Your pick'}
          </p>
          <h2>{featured.name}</h2>
          <p className="mLine">{featured.line}</p>
          <p className="mBackPrint">
            <span>On the back</span>
            {featured.back(profile)}
          </p>
          <div className="mSizes" role="group" aria-label="Size">
            {SIZES.map((s) => (
              <button key={s} type="button" aria-pressed={size === s} onClick={() => setSize(s)}>
                {s}
              </button>
            ))}
          </div>
          <button type="button" className="mPill" onClick={() => add(featured)}>
            Add to bag · €{featured.price}
          </button>
        </div>
      </section>

      {stops.length > 1 && (
        <section
          className="mRoad"
          style={{ '--c': profile.accentColor } as CSSProperties}
          aria-labelledby="road"
        >
          <div className="mRoadArt">
            {road.data ? (
              <img src={road.data.url} alt="Poster of your route between stages that night" />
            ) : (
              <p>{road.error ? message(road.error) : 'Drawing your night'}</p>
            )}
          </div>
          <div className="mRoadBody">
            <p className="mKicker">New · Poster</p>
            <h2 id="road">
              Your road
              <br />
              that night
            </h2>
            <p className="mLine">
              Every stage you hit, in the order you hit them. Drawn from your bracelet.
            </p>
            <ol className="mRoadList">
              {stops.slice(0, 5).map((s) => (
                <li key={s.at}>
                  <b>{String(s.at).padStart(2, '0')}</b>
                  <span>{s.artist}</span>
                  <small>{s.stage}</small>
                </li>
              ))}
              {stops.length > 5 && <li className="mMore">+ {stops.length - 5} more stops</li>}
            </ol>
            <div className="mRoadActions">
              <button
                type="button"
                className="mPill"
                disabled={!poster}
                onClick={() => poster && add(poster, 'A3')}
              >
                Add poster · €{ROAD_PRICE}
              </button>
              <button type="button" className="mGhost" disabled={!poster} onClick={savePoster}>
                Save image
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="mCollection" aria-labelledby="collection">
        <h2 id="collection">The collection</h2>
        <div className="mGrid">
          {CATALOG.map((tee) => (
            <article
              key={tee.id}
              className="mCard"
              style={{ '--c': tee.color } as CSSProperties}
              aria-current={tee.id === featured.id}
            >
              <button type="button" className="mCardArt" onClick={() => pick(tee)}>
                <img src={tee.image} alt={`${tee.name} tee`} loading="lazy" />
                {isMatched(tee, profile) && <span className="mTag">Your match</span>}
              </button>
              <div className="mCardBody">
                <div>
                  <h3>{tee.name}</h3>
                  <p>{tee.line}</p>
                </div>
                <button
                  type="button"
                  className="mAdd"
                  aria-label={`Add ${tee.name} to bag`}
                  onClick={() => add(tee)}
                >
                  €{tee.price} +
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      <div className="mFoot">
        Pick up at the merch tent, or we ship it to you. <Tri size={10} />
      </div>

      {bagOpen && (
        <BagDrawer
          items={cart}
          onClose={() => setBagOpen(false)}
          onQty={(key, delta) =>
            setCart((prev) =>
              prev
                .map((i) => (i.key === key ? { ...i, qty: i.qty + delta } : i))
                .filter((i) => i.qty > 0),
            )
          }
          onCheckout={() => {
            setCart([])
            return `BP-${Math.random().toString(36).slice(2, 7).toUpperCase()}`
          }}
        />
      )}
    </>
  )
}
