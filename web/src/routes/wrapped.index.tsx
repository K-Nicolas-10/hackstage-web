import '@/wrapped/story.css'
import '@fontsource/anton'
import '@fontsource-variable/montserrat'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Contours, Tri } from '@/wrapped/art'

export const Route = createFileRoute('/wrapped/')({
  component: Claim,
  validateSearch: (s: Record<string, unknown>): { with?: string } =>
    typeof s.with === 'string' ? { with: s.with } : {},
})

function Claim() {
  const navigate = useNavigate()
  const friend = Route.useSearch().with
  return (
    <main className="wrapped">
      <div className="wStory">
        <Contours shift={2} />
        <form
          className="wSlide wClaim"
          onSubmit={(e) => {
            e.preventDefault()
            const code = String(new FormData(e.currentTarget).get('code')).trim().toUpperCase()
            navigate({
              to: '/wrapped/$code',
              params: { code },
              search: friend ? { with: friend } : {},
            })
          }}
        >
          <p className="wKicker">
            <Tri /> {friend ? 'A friend wants to compare' : 'Festival Wrapped'}
          </p>
          <h1 className="wBig">Enter your bracelet code</h1>
          <label htmlFor="claim" className="wLead">
            It's printed on your bracelet, next to the QR code.
          </label>
          <input
            id="claim"
            name="code"
            required
            maxLength={10}
            placeholder="10 characters"
            autoComplete="off"
          />
          <button className="wPill">{friend ? 'See our match' : 'Open my Wrapped'}</button>
        </form>
      </div>
    </main>
  )
}
