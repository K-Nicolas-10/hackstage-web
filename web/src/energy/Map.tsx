import { useEffect, useState } from 'react'
import venue from '../../../internal/beachplease/map.jpg'
import './map.css'

import { stages, stageMetrics } from './stages'
import { download } from '@/intelligence/export'
import { headline } from '@/intelligence/night'

function sample(i: number, t: number) {
  const stage = stages[i]
  return {
    ...stage,
    i,
    ...stageMetrics(i, t < 0 ? t + 60 : t),
    artist: t < 0 ? stage.previous : stage.artist,
  }
}
const tint = (v: number) => (v >= 80 ? '#c1ff36' : v >= 60 ? '#ff9461' : '#b89aff')
function clock(t: number) {
  const mins = (23 * 60 + Math.floor(t) + 1440) % 1440
  return [Math.floor(mins / 60), mins % 60].map((n) => String(n).padStart(2, '0')).join(':')
}

export default function EnergyMap() {
  const [tick, setTick] = useState(0)
  const [selected, select] = useState(0)
  const [past, setPast] = useState<number>()
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 2000)
    return () => clearInterval(timer)
  }, [])
  const now = 20 + tick / 30
  const minute = past === undefined ? now : Math.max(now - 60, past)
  const data = stages.map((_, i) => sample(i, minute))
  const stage = data[selected]
  const history = Array.from({ length: 61 }, (_, i) =>
    sample(selected, i === 60 ? now : Math.floor(now) - 60 + i),
  )
  const best = history.reduce((a, b) => (a.score > b.score ? a : b))
  const ranking = [...data].sort((a, b) => b.score - a.score)
  return (
    <main className="energyMap">
      <header>
        <span>▼ BPConnect</span>
        <a href="/intelligence">Intelligence ↗</a>
        <a href="/wrapped/DEMO123456#energy">View Wrapped ↗</a>
      </header>
      <div className="energyTitle">
        <h1>Crowd energy</h1>
        <span>Simulated · {clock(minute)}</span>
      </div>
      <div className="energyBrief">
        <div>
          <a href="/intelligence">Organizer intelligence ↗</a>
          <p>{headline}</p>
        </div>
        <button onClick={() => download('html')}>Download demo report ↓</button>
      </div>
      <div className="energyGrid">
        <section>
          <div className="venue">
            <img src={venue} alt="Beach, Please! festival grounds" />
            {data.map((s) => (
              <button
                key={s.i}
                style={
                  {
                    left: s.x + '%',
                    top: s.y + '%',
                    '--heat': tint(s.score),
                    '--size': 16 + s.score * 0.17 + 'cqw',
                  } as React.CSSProperties
                }
                aria-pressed={s.i === selected}
                onClick={() => select(s.i)}
              >
                <b>{s.score}</b>
                {s.name}
              </button>
            ))}
          </div>
          <div className="energyLegend">
            {[
              [0, '0–59'],
              [60, '60–79'],
              [80, '80–100'],
            ].map(([n, label]) => (
              <span key={n} style={{ color: tint(Number(n)) }}>
                ● {label}
              </span>
            ))}
            <span>Movement score</span>
          </div>
        </section>
        <section className="energyList">
          <h2>{past === undefined ? 'Live artist ranking' : 'Artist ranking'}</h2>
          {ranking.map((s, i) => (
            <button key={s.i} aria-pressed={selected === s.i} onClick={() => select(s.i)}>
              <span>0{i + 1}</span>
              <div>
                {s.artist}
                <small>{s.name}</small>
              </div>
              <b style={{ color: tint(s.score) }}>{s.score}</b>
            </button>
          ))}
        </section>
        <section className="energyHistory">
          <div>
            <h2>
              {stage.name} · {stage.artist}
            </h2>
            <button aria-pressed={past === undefined} onClick={() => setPast(undefined)}>
              ● {past === undefined ? 'Live' : 'Go live'}
            </button>
          </div>
          <p>
            <b>{stage.score}/100 energy</b> · <b>{stage.retained}% retained</b> · Last hour peak{' '}
            {best.score}/100 during {best.artist}
          </p>
          <div className="energyTrack">
            {history.map((s, i) => (
              <i
                key={i}
                style={{
                  height: s.score + '%',
                  background: tint(s.score),
                  opacity: i <= Math.ceil(60 + minute - now) ? 1 : 0.28,
                }}
              />
            ))}
            <input
              type="range"
              min="0"
              max="60"
              aria-label="Minutes into last hour"
              aria-valuetext={clock(minute)}
              value={Math.max(0, Math.ceil(60 + minute - now))}
              onChange={(event) => {
                const n = event.target.valueAsNumber
                setPast(n === 60 ? undefined : Math.floor(now) - 60 + n)
              }}
            />
          </div>
          <div>
            {[60, 45, 30, 15, 0].map((offset) => (
              <span key={offset}>{clock(now - offset)}</span>
            ))}
          </div>
        </section>
      </div>
    </main>
  )
}
