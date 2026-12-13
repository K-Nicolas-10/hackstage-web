import {
  AiMagicIcon,
  Cancel01Icon,
  Download04Icon,
  ShoppingBagAddIcon,
  SparklesIcon,
} from '@hugeicons/core-free-icons'
import { useEffect, useState } from 'react'
import { Icon } from '@/common'
import { notify } from '@/feedback'
import {
  PRINT_FINISHES,
  SIZES,
  type ImprintMode,
  type PrintFinish,
  type PrintFinishId,
  type TeeProduct,
  type TeeSize,
} from './catalog'
import { exportMerchSpecPng } from './compositor'
import { EnergyWave } from './EnergyWave'
import { buildAiPrompt, crowdRankLabel, editionSerial, type WrappedProfile } from './stats'

const IMPRINTS: { id: ImprintMode; label: string }[] = [
  { id: 'backspec', label: 'Full Stat Spec' },
  { id: 'woven', label: 'Woven Hem Tag' },
  { id: 'pure', label: 'Artwork Only' },
]

export function AtelierModal({
  tee,
  profile,
  initialFinish,
  initialSize,
  onClose,
  onAdd,
}: {
  tee: TeeProduct
  profile: WrappedProfile
  initialFinish: PrintFinishId
  initialSize: TeeSize
  onClose: () => void
  onAdd: (item: {
    tee: TeeProduct
    size: TeeSize
    finish: PrintFinish
    imprint: ImprintMode
    serial: string
  }) => void
}) {
  const [size, setSize] = useState<TeeSize>(initialSize)
  const [finishId, setFinishId] = useState<PrintFinishId>(initialFinish)
  const [imprint, setImprint] = useState<ImprintMode>('backspec')
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onClose])

  const finish = PRINT_FINISHES.find((f) => f.id === finishId) ?? PRINT_FINISHES[0]
  const serial = editionSerial(profile, tee.dropCode)
  const prompt = buildAiPrompt(profile, tee.name, tee.garmentColor, tee.artDirection)
  const pyCmd = [
    'python3 web/src/shop/generate_merch.py',
    `--stage "${profile.topStage}"`,
    `--artist "${profile.topArtist}"`,
    `--archetype "${profile.archetype}"`,
    `--energy ${profile.peakEnergy}`,
    `--minutes ${profile.musicMinutes}`,
    `--color "${tee.garmentColor}"`,
    '--stamp',
  ].join(' \\\n  ')

  async function handleExport() {
    setExporting(true)
    try {
      await exportMerchSpecPng({ tee, profile, finish, imprint, size })
      notify(`Downloaded 1-of-1 spec PNG (${serial})`)
    } finally {
      setExporting(false)
    }
  }

  async function copyCli() {
    try {
      await navigator.clipboard.writeText(pyCmd)
      notify('Copied Nano Banana 3 Python command')
    } catch {
      notify('Could not copy to clipboard', 'error')
    }
  }

  return (
    <div
      className="shopBackdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Customize ${tee.name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="shopModal">
        <div className="shopModalVisual">
          <img
            className="shopTeeImg"
            src={tee.image}
            alt={`${tee.name} in ${tee.garmentColor}`}
            style={{ filter: finish.cssFilter }}
          />
          {finish.accentTint !== 'transparent' && (
            <div className="shopTintOverlay" style={{ background: finish.accentTint }} />
          )}
          <span className="shopHeroBadge">
            <Icon icon={SparklesIcon} size={13} />
            Nano Banana 3 · 1-of-1
          </span>
          {imprint !== 'pure' && (
            <div className="shopImprintPlate">
              <span className="shopImprintSerial">{serial}</span>
              <span className="shopImprintLine">
                {profile.topStage.toUpperCase()} · {profile.topArtist.toUpperCase()}
              </span>
              {imprint === 'backspec' && (
                <EnergyWave curve={profile.energyCurve} color={profile.accentColor} />
              )}
              <span className="shopImprintMeta">
                PEAK {profile.peakEnergy}/100 · {profile.musicMinutes} MIN · SIZE {size}
              </span>
            </div>
          )}
        </div>

        <div className="shopModalBody">
          <div className="shopModalHeader">
            <div>
              <div className="shopHeroSerial">
                DROP {tee.dropCode} · {serial}
              </div>
              <h2 className="shopHeroName">{tee.name}</h2>
              <p className="shopFabric">{tee.fabric}</p>
            </div>
            <button
              type="button"
              className="shopCloseBtn"
              aria-label="Close studio"
              onClick={onClose}
            >
              <Icon icon={Cancel01Icon} size={17} />
            </button>
          </div>

          <p className="shopCardSub">{tee.artDirection}</p>

          <div className="shopStatPills">
            <span className="shopStatPill">
              <em>01</em> {profile.topStage} ({crowdRankLabel(profile.crowdPercentBehind)})
            </span>
            <span className="shopStatPill">
              <em>02</em> {profile.peakEnergy}/100 Peak Pulse
            </span>
            <span className="shopStatPill">
              <em>03</em> {profile.topArtist} · {profile.musicMinutes}m
            </span>
          </div>

          <div className="shopControlBlock">
            <span className="shopControlLabel">AI Print Finish</span>
            <div className="shopSegRow">
              {PRINT_FINISHES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="shopFinishBtn"
                  aria-pressed={finishId === item.id}
                  onClick={() => setFinishId(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <span className="shopFabric">{finish.note}</span>
          </div>

          <div className="shopControlBlock">
            <span className="shopControlLabel">Wrapped Stat Imprint</span>
            <div className="shopSegRow">
              {IMPRINTS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="shopFinishBtn"
                  aria-pressed={imprint === item.id}
                  onClick={() => setImprint(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="shopControlBlock">
            <span className="shopControlLabel">Boxy Oversized Fit · Size</span>
            <div className="shopSegRow">
              {SIZES.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="shopSizeBtn"
                  aria-pressed={size === s}
                  onClick={() => setSize(s)}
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
              onClick={() => {
                onAdd({ tee, size, finish, imprint, serial })
                onClose()
              }}
            >
              <Icon icon={ShoppingBagAddIcon} size={17} />
              Add 1-of-1 to Bag · €{tee.price}
            </button>
            <button
              type="button"
              className="shopGhostBtn"
              disabled={exporting}
              onClick={() => void handleExport()}
            >
              <Icon icon={Download04Icon} size={16} />
              {exporting ? 'Rendering…' : 'Spec PNG'}
            </button>
          </div>

          <details className="shopBlueprint">
            <summary>
              <span>
                <Icon icon={AiMagicIcon} size={15} />
                AI Generation Blueprint (Nano Banana 3 + Python)
              </span>
              <small className="muted">Inspect prompt</small>
            </summary>
            <pre>{prompt}</pre>
            <pre>{pyCmd}</pre>
            <div className="shopCopyRow">
              <button type="button" className="shopCodeBtn" onClick={() => void copyCli()}>
                Copy Python CLI
              </button>
            </div>
          </details>
        </div>
      </div>
    </div>
  )
}
