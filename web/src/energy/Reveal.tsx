import type { Energy } from './sample'

export function Reveal({ energy: e, peak }: { energy: Energy; peak: boolean }) {
  return (
    <section className="energyReveal">
      <p className="wKicker">{peak ? 'Your peak 30 minutes' : 'Time in motion'}</p>
      <h2>
        {peak ? e.peak : e.active}
        <small>{peak ? '/100' : 'MIN'}</small>
      </h2>
      <p>{peak ? 'Average movement score' : 'of high-energy movement'}</p>
      <figure>
        <div className="energyBars" aria-hidden="true">
          {e.levels.map((v, i) => (
            <i
              key={i}
              style={{ height: v + '%', animationDelay: Math.sqrt(i) * 75 + 'ms' }}
              data-hot={i >= e.start && i < e.start + 6}
            />
          ))}
        </div>
        <figcaption>
          <span>{e.from}</span>
          <span>{e.window}</span>
          <span>{e.to}</span>
        </figcaption>
      </figure>
      {peak ? (
        <div className="peakBand">
          <b>{e.artist ?? e.stage}</b>
          <span>
            {e.artist && e.stage + ' • '}
            {e.window}
          </span>
        </div>
      ) : (
        <strong>
          Peak energy <span>{e.peak}/100</span>
        </strong>
      )}
    </section>
  )
}
