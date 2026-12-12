import { useSyncExternalStore } from 'react'
import { AlertDialog } from 'radix-ui'
import { AnimatePresence, motion } from 'motion/react'
import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  RefreshIcon,
  Cancel01Icon,
} from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { Icon } from '@/common'
import { message } from '@/api'

type Question = {
  title: string
  body?: string
  action: string
  danger?: boolean
  resolve: (ok: boolean) => void
}
type Tone = 'ok' | 'error' | 'warning' | 'critical'
type Action = { label: string; run: () => void }
type Note = { id: number; text: string; tone: Tone; action?: Action }

let question: Question | undefined
let notes: Note[] = []
let version = 0
let next = 0
const listeners = new Set<() => void>()
function emit() {
  version++
  listeners.forEach((l) => l())
}
function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Ask resolves to true only when the person presses the action button. */
export function ask(q: Omit<Question, 'resolve'>) {
  question?.resolve(false)
  return new Promise<boolean>((resolve) => {
    question = { ...q, resolve }
    emit()
  })
}

export function notify(text: string, tone: Tone = 'ok', action?: Action) {
  const id = ++next
  notes = [...notes.slice(-2), { id, text, tone, action }]
  emit()
  setTimeout(() => dismiss(id), tone === 'ok' ? 3500 : 8000)
}

function dismiss(id: number) {
  notes = notes.filter((n) => n.id !== id)
  emit()
}

function answer(ok: boolean) {
  question?.resolve(ok)
  question = undefined
  emit()
}

export function Feedback() {
  useSyncExternalStore(subscribe, () => version)
  return (
    <>
      <AlertDialog.Root open={!!question} onOpenChange={(open) => !open && answer(false)}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="dialogOverlay" />
          <AlertDialog.Content className="dialog">
            <AlertDialog.Title>{question?.title}</AlertDialog.Title>
            {question?.body ? (
              <AlertDialog.Description>{question.body}</AlertDialog.Description>
            ) : (
              <AlertDialog.Description className="sr-only">
                {question?.title}
              </AlertDialog.Description>
            )}
            <div className="dialogActions">
              <AlertDialog.Cancel asChild>
                <Button variant="secondary">Cancel</Button>
              </AlertDialog.Cancel>
              <AlertDialog.Action asChild>
                <Button
                  variant={question?.danger ? 'destructive' : 'default'}
                  onClick={() => answer(true)}
                >
                  {question?.action}
                </Button>
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
      <ol className="toasts" aria-live="polite">
        <AnimatePresence initial={false}>
          {notes.map((n) => (
            <motion.li
              key={n.id}
              layout
              className={'toast ' + n.tone}
              role={n.tone === 'ok' ? 'status' : 'alert'}
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.14 } }}
              transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
            >
              <Icon icon={n.tone === 'ok' ? CheckmarkCircle02Icon : Alert02Icon} size={18} />
              <span>{n.text}</span>
              {n.action && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    n.action!.run()
                    dismiss(n.id)
                  }}
                >
                  {n.action.label}
                </Button>
              )}
              <button aria-label="Dismiss" onClick={() => dismiss(n.id)}>
                <Icon icon={Cancel01Icon} size={14} />
              </button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
    </>
  )
}

/** Status fills the page area while data loads, or explains why it failed. */
export function Status({
  label,
  error,
  retry,
}: {
  label: string
  error?: unknown
  retry?: () => void
}) {
  return (
    <div className="center">
      <div className="status" role={error ? 'alert' : 'status'}>
        {error ? (
          <>
            <span className="statusIcon">
              <Icon icon={Alert02Icon} size={22} />
            </span>
            <p>{message(error)}</p>
            {retry && (
              <Button variant="secondary" onClick={retry}>
                <Icon icon={RefreshIcon} size={16} />
                Try again
              </Button>
            )}
          </>
        ) : (
          <>
            <span className="spinner" aria-hidden="true" />
            <p className="muted">{label}</p>
          </>
        )}
      </div>
    </div>
  )
}
