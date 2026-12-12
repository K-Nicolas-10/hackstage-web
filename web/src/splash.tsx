import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import '@fontsource-variable/montserrat/wght-italic.css'
import logo from '@/logo.svg?raw'

const word = [...'connect']
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const intro = reduced ? 1000 : 3900
const seenKey = 'bp-splash-seen'

/**
 * Splash plays the logo reveal once per tab session. A click or any key skips it.
 * After ready turns true, the mark flies into the first visible page logo, or fades without one.
 */
export function Splash({ ready }: { ready: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  const [gone, setGone] = useState(() => sessionStorage.getItem(seenKey) != null)
  const [played, setPlayed] = useState(false)
  const [flight, setFlight] = useState<CSSProperties>()
  const leaving = played && ready
  function skip() {
    root.current?.getAnimations({ subtree: true }).forEach((a) => a.finish())
    setPlayed(true)
  }
  useEffect(() => {
    if (gone) return
    sessionStorage.setItem(seenKey, '1')
    document.documentElement.classList.add('splashing')
    const timer = setTimeout(() => setPlayed(true), intro)
    // Capture on window stops the skip key before page shortcuts see it.
    const key = (e: KeyboardEvent) => {
      e.stopPropagation()
      skip()
    }
    addEventListener('keydown', key, { capture: true, once: true })
    return () => {
      clearTimeout(timer)
      removeEventListener('keydown', key, { capture: true })
      document.documentElement.classList.remove('splashing')
    }
  }, [gone])
  useLayoutEffect(() => {
    if (!leaving) return
    const mark = root.current!.querySelector('.splashBP')!.getBoundingClientRect()
    const target = [...document.querySelectorAll('.brand img')]
      .map((img) => img.getBoundingClientRect())
      .find((r) => r.width > 0)
    if (target && !reduced)
      setFlight({
        '--fly-x': target.x + target.width / 2 - (mark.x + mark.width / 2) + 'px',
        '--fly-y': target.y + target.height / 2 - (mark.y + mark.height / 2) + 'px',
        '--fly-scale': target.height / mark.height,
      } as CSSProperties)
    const timer = setTimeout(() => setGone(true), 1100)
    return () => clearTimeout(timer)
  }, [leaving])
  if (gone) return null
  return (
    <div
      ref={root}
      className={'splash' + (leaving ? ' leave' : '') + (flight ? ' fly' : '')}
      style={flight}
      role="status"
      onPointerDown={skip}
    >
      <svg width="0" height="0" aria-hidden="true">
        {/* Blur plus an alpha threshold makes each chain link melt into its letter. */}
        <filter id="splash-goo">
          <feGaussianBlur stdDeviation="2.5" />
          <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 19 -8" />
        </filter>
      </svg>
      <div className="splashMark" aria-hidden="true">
        <span className="splashBP" dangerouslySetInnerHTML={{ __html: logo }} />
        <span className="splashWord">
          {word.map((letter, i) => (
            <span key={i} style={{ '--i': i } as CSSProperties}>
              <i />
              <span>{letter}</span>
            </span>
          ))}
        </span>
      </div>
      <p>The festival ends. The experience doesn't.</p>
      <span className="sr-only">Loading BPConnect</span>
    </div>
  )
}
