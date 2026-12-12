import '@fontsource/anton'
import '@/shop/shop.css'
import {
  AiMagicIcon,
  Download04Icon,
  PaintBrush01Icon,
  ShoppingBag02Icon,
  ShoppingBagAddIcon,
  SparklesIcon,
  TShirtIcon,
} from '@hugeicons/core-free-icons'
import { useMutation } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { message, wrappedApi } from '@/api'
import { Icon } from '@/common'
import { notify } from '@/feedback'
import { AtelierModal } from '@/shop/AtelierModal'
import { BagDrawer, type CartEntry } from '@/shop/BagDrawer'
import {
  CATALOG,
  PRINT_FINISHES,
  SIZES,
  featuredTeeFor,
  isMatched,
  type ImprintMode,
  type PrintFinish,
  type PrintFinishId,
  type StatFocus,
  type TeeProduct,
  type TeeSize,
} from '@/shop/catalog'
import { exportMerchSpecPng } from '@/shop/compositor'
import { EnergyWave } from '@/shop/EnergyWave'
import {
  ARCHETYPES,
  ARTISTS,
  PRESETS,
  STAGES,
  buildEnergyCurve,
  crowdRankLabel,
  editionSerial,
  profileFromWrapped,
  type WrappedProfile,
} from '@/shop/stats'
import { design } from '@/wrapped/mascot'
import { duration } from '@/wrapped/recap'

export const Route = createFileRoute('/shop')({ component: Shop })

type FilterTab = 'all' | 'matched' | StatFocus

function Shop() {
  const [profile, setProfile] = useState<WrappedProfile>(PRESETS[0])
  const [codeInput, setCodeInput] = useState('')
  const [editingStats, setEditingStats] = useState(false)
  const [filter, setFilter] = useState<FilterTab>('all')
  const [heroSize, setHeroSize] = useState<TeeSize>('L')
  const [heroFinishId, setHeroFinishId] = useState<PrintFinishId>('studio')
  const [heroExporting, setHeroExporting] = useState(false)
  const [inspecting, setInspecting] = useState<TeeProduct | null>(null)
  const [bagOpen, setBagOpen] = useState(false)
  const [cart, setCart] = useState<CartEntry[]>([])

  const lookup = useMutation({
    mutationFn: async (raw: string) => {
      const code = raw.trim().toUpperCase()
      const data = await wrappedApi.getWrapped({ claimCode: code })
      return profileFromWrapped(code, data)
    },
    onSuccess: (loaded) => {
      setProfile(loaded)
      setCodeInput('')
      notify(`Loaded Wrapped stats for bracelet ${loaded.code}`)
    },
    onError: (e) => notify(message(e), 'error'),
  })

  const heroTee = useMemo(() => featuredTeeFor(profile), [profile])
  const heroFinish = PRINT_FINISHES.find((f) => f.id === heroFinishId) ?? PRINT_FINISHES[0]
  const heroSerial = editionSerial(profile, heroTee.dropCode)

  const visibleTees = useMemo(() => {
    if (filter === 'all') return CATALOG
    if (filter === 'matched') return CATALOG.filter((t) => isMatched(t, profile))
    return CATALOG.filter((t) => t.statFocus === filter)
  }, [filter, profile])

  const bagCount = cart.reduce((sum, item) => sum + item.qty, 0)

  function patchProfile(patch: Partial<WrappedProfile>) {
    setProfile((prev) => {
      const next = { ...prev, ...patch, source: 'custom' as const, id: 'custom' }
      if (patch.archetype) {
        next.accentColor = design(patch.archetype).color
      }
      if (patch.peakEnergy !== undefined) {
        next.energyCurve = buildEnergyCurve(patch.peakEnergy, next.musicMinutes)
      }
      return next
    })
  }

  function addToBag(entry: {
    tee: TeeProduct
    size: TeeSize
    finish: PrintFinish
    imprint: ImprintMode
    serial: string
  }) {
    const key = `${entry.tee.id}:${entry.size}:${entry.finish.id}:${entry.imprint}:${entry.serial}`
    const statsSummary = `${profile.topStage} · ${profile.peakEnergy}/100 Peak · ${profile.topArtist}`
    setCart((prev) => {
      const existing = prev.find((i) => i.key === key)
      if (existing) {
        return prev.map((i) => (i.key === key ? { ...i, qty: i.qty + 1 } : i))
      }
      return [...prev, { ...entry, key, statsSummary, qty: 1 }]
    })
    notify(`Added ${entry.tee.name} (${entry.size}) to bag`)
  }

  function updateQty(key: string, delta: number) {
    setCart((prev) =>
      prev
        .map((item) => (item.key === key ? { ...item, qty: item.qty + delta } : item))
        .filter((item) => item.qty > 0),
    )
  }

  function removeItem(key: string) {
    setCart((prev) => prev.filter((item) => item.key !== key))
  }

  function checkout(fulfillment: 'booth' | 'ship') {
    const ref = `BP-${Math.random().toString(36).slice(2, 7).toUpperCase()}`
    setCart([])
    notify(
      fulfillment === 'booth'
        ? `Reserved booth print ticket ${ref}`
        : `Reserved courier drop ${ref}`,
    )
    return ref
  }

  async function downloadHeroSpec() {
    setHeroExporting(true)
    try {
      await exportMerchSpecPng({
        tee: heroTee,
        profile,
        finish: heroFinish,
        imprint: 'backspec',
        size: heroSize,
      })
      notify(`Saved 1-of-1 lookbook PNG (${heroSerial})`)
    } finally {
      setHeroExporting(false)
    }
  }

  return (
    <main className="shop">
      <div className="shopInner">
        <div className="shopTop">
          <div>
            <div className="shopKicker">
              <Icon icon={SparklesIcon} size={14} />
              {profile.festival} · Wrapped Merch Atelier · Nano Banana 3
            </div>
            <h1 className="shopTitle">Wear Your Festival Telemetry</h1>
            <p className="shopSubtitle">
              Heavyweight 280gsm boxy tees generated by AI and edition-stamped with three stats from
              your Wrapped: Top Stage Rank, Peak Energy Pulse, and #1 Artist Soundtrack.
            </p>
          </div>

          <div className="shopTopActions">
            <form
              className="shopCodeForm"
              onSubmit={(e) => {
                e.preventDefault()
                if (codeInput.trim()) lookup.mutate(codeInput)
              }}
            >
              <input
                aria-label="Bracelet claim code"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                maxLength={10}
                placeholder="Bracelet code…"
                autoComplete="off"
              />
              <button
                type="submit"
                className="shopCodeBtn"
                disabled={!codeInput.trim() || lookup.isPending}
              >
                {lookup.isPending ? 'Loading…' : 'Sync'}
              </button>
            </form>

            <button type="button" className="shopBagBtn" onClick={() => setBagOpen(true)}>
              <Icon icon={ShoppingBag02Icon} size={17} />
              Bag
              <span className="shopBagCount">{bagCount}</span>
            </button>
          </div>
        </div>

        <section className="shopWrappedPanel" aria-label="Your three Wrapped stats">
          <div className="shopPresetBar">
            <div className="shopPresets">
              <span className="shopPresetsLabel">Wrapped Profile</span>
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="shopChip"
                  aria-pressed={profile.id === preset.id}
                  onClick={() => setProfile(preset)}
                >
                  <span className="shopDot" style={{ background: preset.accentColor }} />
                  {preset.label}
                </button>
              ))}
              {profile.source === 'bracelet' && (
                <span className="shopChip" aria-pressed="true">
                  <span className="shopDot" style={{ background: profile.accentColor }} />
                  Bracelet {profile.code}
                </span>
              )}
            </div>

            <button
              type="button"
              className="shopTuneBtn"
              aria-expanded={editingStats}
              onClick={() => setEditingStats((v) => !v)}
            >
              <Icon icon={PaintBrush01Icon} size={14} />
              {editingStats ? 'Hide stat studio' : 'Customize 3 stats'}
            </button>
          </div>

          <div className="shopStatsGrid">
            <div className="shopStatCard">
              <div className="shopStatHead">
                <span>01 · Top Stage & Crowd Rank</span>
                <span className="shopStatTag">{crowdRankLabel(profile.crowdPercentBehind)}</span>
              </div>
              <div className="shopStatMain">
                <span className="shopStatVal">{profile.topStage}</span>
              </div>
              <span className="shopStatSub">
                {duration(profile.topStageMinutes)} in front of the booth · imprinted on hem spec
              </span>
            </div>

            <div className="shopStatCard">
              <div className="shopStatHead">
                <span>02 · Peak Energy Pulse</span>
                <span className="shopStatTag">{profile.peakWindow}</span>
              </div>
              <div className="shopStatMain">
                <span className="shopStatVal">{profile.peakEnergy} / 100</span>
                <EnergyWave curve={profile.energyCurve} color={profile.accentColor} />
              </div>
              <span className="shopStatSub">
                {profile.energeticMinutes} high-energy minutes · shapes your waveform graphic
              </span>
            </div>

            <div className="shopStatCard">
              <div className="shopStatHead">
                <span>03 · Archetype & #1 Artist</span>
                <span className="shopStatTag">{profile.musicMinutes} min live</span>
              </div>
              <div className="shopStatMain">
                <span className="shopStatVal">{profile.topArtist}</span>
              </div>
              <span className="shopStatSub">
                {profile.archetype} · {profile.setsCount} full sets caught
              </span>
            </div>
          </div>

          {editingStats && (
            <div className="shopEditor">
              <label className="shopField">
                <span>Top Stage</span>
                <select
                  value={profile.topStage}
                  onChange={(e) => patchProfile({ topStage: e.target.value })}
                >
                  {STAGES.map((stage) => (
                    <option key={stage} value={stage}>
                      {stage}
                    </option>
                  ))}
                </select>
              </label>

              <label className="shopField">
                <span>#1 Artist Set</span>
                <select
                  value={profile.topArtist}
                  onChange={(e) => patchProfile({ topArtist: e.target.value })}
                >
                  {ARTISTS.map((artist) => (
                    <option key={artist} value={artist}>
                      {artist}
                    </option>
                  ))}
                </select>
              </label>

              <label className="shopField">
                <span>Festival Archetype</span>
                <select
                  value={profile.archetype}
                  onChange={(e) => patchProfile({ archetype: e.target.value })}
                >
                  {ARCHETYPES.map((arch) => (
                    <option key={arch} value={arch}>
                      {arch}
                    </option>
                  ))}
                </select>
              </label>

              <label className="shopField">
                <span>Peak Energy</span>
                <div className="shopRangeRow">
                  <input
                    type="range"
                    min={50}
                    max={100}
                    value={profile.peakEnergy}
                    onChange={(e) => patchProfile({ peakEnergy: Number(e.target.value) })}
                  />
                  <output>{profile.peakEnergy}</output>
                </div>
              </label>

              <label className="shopField">
                <span>Live Music Min</span>
                <div className="shopRangeRow">
                  <input
                    type="range"
                    min={60}
                    max={540}
                    step={5}
                    value={profile.musicMinutes}
                    onChange={(e) => patchProfile({ musicMinutes: Number(e.target.value) })}
                  />
                  <output>{profile.musicMinutes}m</output>
                </div>
              </label>
            </div>
          )}
        </section>

        <section className="shopHero" aria-label="Recommended 1-of-1 drop">
          <div className="shopHeroVisual">
            <img
              className="shopTeeImg"
              src={heroTee.image}
              alt={`${heroTee.name} customized for ${profile.archetype}`}
              style={{ filter: heroFinish.cssFilter }}
            />
            {heroFinish.accentTint !== 'transparent' && (
              <div className="shopTintOverlay" style={{ background: heroFinish.accentTint }} />
            )}
            <span className="shopHeroBadge">
              <Icon icon={AiMagicIcon} size={13} />
              Matched to {profile.archetype}
            </span>
            <div className="shopImprintPlate">
              <span className="shopImprintSerial">{heroSerial}</span>
              <span className="shopImprintLine">
                {profile.topStage.toUpperCase()} · {profile.topArtist.toUpperCase()}
              </span>
              <EnergyWave curve={profile.energyCurve} color={profile.accentColor} />
              <span className="shopImprintMeta">
                PEAK {profile.peakEnergy}/100 · {profile.musicMinutes} MIN · SIZE {heroSize}
              </span>
            </div>
          </div>

          <div className="shopHeroBody">
            <div>
              <div className="shopHeroSerial">YOUR SIGNATURE 1-OF-1 EDITION · {heroSerial}</div>
              <h2 className="shopHeroName">{heroTee.name}</h2>
              <p className="shopHeroDesc">{heroTee.artDirection}</p>
              <div className="shopHeroPriceRow">
                <span className="shopPrice">€{heroTee.price}</span>
                <span className="shopFabric">{heroTee.fabric}</span>
              </div>
            </div>

            <div className="shopStatPills">
              <span className="shopStatPill">
                <em>STAGE</em> {profile.topStage} · {crowdRankLabel(profile.crowdPercentBehind)}
              </span>
              <span className="shopStatPill">
                <em>PULSE</em> {profile.peakEnergy}/100 Peak
              </span>
              <span className="shopStatPill">
                <em>SET</em> {profile.topArtist} · {profile.musicMinutes}m
              </span>
            </div>

            <div className="shopControlBlock">
              <span className="shopControlLabel">AI Print Finish</span>
              <div className="shopSegRow">
                {PRINT_FINISHES.map((finish) => (
                  <button
                    key={finish.id}
                    type="button"
                    className="shopFinishBtn"
                    aria-pressed={heroFinishId === finish.id}
                    onClick={() => setHeroFinishId(finish.id)}
                  >
                    {finish.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="shopControlBlock">
              <span className="shopControlLabel">Select Size · Boxy Drop-Shoulder</span>
              <div className="shopSegRow">
                {SIZES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="shopSizeBtn"
                    aria-pressed={heroSize === s}
                    onClick={() => setHeroSize(s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="shopActionRow">
              <button
                type="button"
                className="shopPrimaryBtn"
                onClick={() =>
                  addToBag({
                    tee: heroTee,
                    size: heroSize,
                    finish: heroFinish,
                    imprint: 'backspec',
                    serial: heroSerial,
                  })
                }
              >
                <Icon icon={ShoppingBagAddIcon} size={17} />
                Add 1-of-1 to Bag · €{heroTee.price}
              </button>
              <button type="button" className="shopGhostBtn" onClick={() => setInspecting(heroTee)}>
                <Icon icon={TShirtIcon} size={16} />
                Studio & AI Prompt
              </button>
              <button
                type="button"
                className="shopGhostBtn"
                disabled={heroExporting}
                onClick={() => void downloadHeroSpec()}
              >
                <Icon icon={Download04Icon} size={16} />
                {heroExporting ? 'Saving…' : 'Spec PNG'}
              </button>
            </div>
          </div>
        </section>

        <section aria-label="Capsule collection">
          <div className="shopSectionHead">
            <div>
              <h2>Wrapped Capsule 26</h2>
              <p>
                Six AI-crafted heavyweight tees. Each garment locks in your unique Wrapped stats and
                edition serial on checkout.
              </p>
            </div>

            <div className="shopFilterTabs" role="group" aria-label="Filter collection">
              {(
                [
                  ['all', 'All 6'],
                  ['matched', 'Your Match'],
                  ['stage', 'Stage'],
                  ['energy', 'Energy'],
                  ['soundtrack', 'Soundtrack'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={filter === id}
                  onClick={() => setFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="shopGrid">
          {visibleTees.map((tee) => {
            const matched = isMatched(tee, profile)
            const serial = editionSerial(profile, tee.dropCode)
            return (
              <article key={tee.id} className="shopCard" data-matched={matched}>
                <button
                  type="button"
                  className="shopCardMedia"
                  onClick={() => setInspecting(tee)}
                  aria-label={`Inspect ${tee.name}`}
                >
                  <img
                    className="shopTeeImg"
                    src={tee.image}
                    alt={`${tee.name} in ${tee.garmentColor}`}
                  />
                  <div className="shopCardTopTags">
                    <span className="shopDropPill">DROP {tee.dropCode}</span>
                    {matched && <span className="shopMatchPill">WRAPPED MATCH</span>}
                  </div>
                  <div className="shopCardImprint">
                    <span>{tee.statTagline(profile)}</span>
                    <b>1/1</b>
                  </div>
                </button>

                <div className="shopCardBody">
                  <div className="shopCardTitleRow">
                    <h3 className="shopCardTitle">{tee.name}</h3>
                    <span className="shopCardPrice">€{tee.price}</span>
                  </div>
                  <p className="shopCardSub">{tee.subtitle}</p>
                  <div className="shopSwatches">
                    <span className="shopSwatchDots" aria-hidden="true">
                      <i style={{ background: tee.garmentHex }} />
                      {tee.inkPalette.map((hex) => (
                        <i key={hex} style={{ background: hex }} />
                      ))}
                    </span>
                    <span>{tee.garmentColor}</span>
                  </div>

                  <div className="shopCardActions">
                    <button
                      type="button"
                      className="shopCardInspect"
                      onClick={() => setInspecting(tee)}
                    >
                      Customize
                    </button>
                    <button
                      type="button"
                      className="shopCardAdd"
                      onClick={() =>
                        addToBag({
                          tee,
                          size: heroSize,
                          finish: PRINT_FINISHES[0],
                          imprint: 'backspec',
                          serial,
                        })
                      }
                    >
                      + Bag ({heroSize})
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </section>
      </div>

      {inspecting && (
        <AtelierModal
          tee={inspecting}
          profile={profile}
          initialFinish={heroFinishId}
          initialSize={heroSize}
          onClose={() => setInspecting(null)}
          onAdd={addToBag}
        />
      )}

      {bagOpen && (
        <BagDrawer
          items={cart}
          onClose={() => setBagOpen(false)}
          onQty={updateQty}
          onRemove={removeItem}
          onCheckout={checkout}
        />
      )}
    </main>
  )
}
