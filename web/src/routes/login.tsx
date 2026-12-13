import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useForm } from '@tanstack/react-form'
import { useState } from 'react'
import { ArrowRight02Icon, ViewIcon, ViewOffIcon } from '@hugeicons/core-free-icons'
import { auth, message, query } from '@/api'
import { Brand, Icon, Tool } from '@/common'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
export const Route = createFileRoute('/login')({ component: Login })
const checks = {
  email: (v: string) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? undefined : 'Enter a valid email'),
  password: (v: string) => (v ? undefined : 'Enter your password'),
}
function Login() {
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [show, setShow] = useState(false)
  const form = useForm({
    defaultValues: { email: '', password: '' },
    onSubmit: async ({ value }) => {
      setError('')
      try {
        const { user } = await auth.login(value)
        query.clear()
        query.setQueryData(['user'], user)
        await navigate({ to: '/live', replace: true })
      } catch (e) {
        setError(message(e))
      }
    },
  })
  return (
    <main className="login">
      <div className="poster">
        <Brand />
        <svg viewBox="0 0 600 620" aria-hidden="true">
          {Array.from({ length: 44 }, (_, i) => (
            <path
              key={i}
              d={`M-20 ${290 + i * 6} Q100 ${390 + i * 5} 166 ${270 + i * 6} T320 ${210 + i * 7} T460 ${112 + i * 7} T640 ${180 + i * 6}`}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              style={{ '--i': i } as React.CSSProperties}
            />
          ))}
        </svg>
        <div>
          <span className="eyebrow">Festival operations</span>
          <p className="posterLine">
            Feel the crowd
            <br />
            in real time.
          </p>
        </div>
      </div>
      <div className="center">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
        >
          <Brand />
          <h1>Sign in</h1>
          <p className="muted">Access your festival workspace.</p>
          {(['email', 'password'] as const).map((name) => (
            <form.Field
              key={name}
              name={name}
              validators={{ onSubmit: ({ value }) => checks[name](value) }}
            >
              {(f) => (
                <label>
                  {name === 'email' ? 'Email address' : 'Password'}
                  <div className="relative">
                    <Input
                      required
                      autoComplete={name === 'email' ? 'username' : 'current-password'}
                      type={name === 'password' && show ? 'text' : name}
                      placeholder={name === 'email' ? 'you@festival.com' : 'Enter your password'}
                      value={f.state.value}
                      onChange={(e) => f.handleChange(e.target.value)}
                    />
                    {name === 'password' && (
                      <Tool
                        icon={show ? ViewOffIcon : ViewIcon}
                        title={show ? 'Hide password' : 'Show password'}
                        onClick={() => setShow(!show)}
                      />
                    )}
                  </div>
                  {f.state.meta.errors[0]}
                </label>
              )}
            </form.Field>
          ))}
          {error && <p role="alert">{error}</p>}
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(pending) => (
              <Button disabled={pending} className="w-full mt-6 h-11">
                {pending ? 'Signing in…' : 'Sign in'}
                <Icon icon={ArrowRight02Icon} />
              </Button>
            )}
          </form.Subscribe>
        </form>
      </div>
    </main>
  )
}
