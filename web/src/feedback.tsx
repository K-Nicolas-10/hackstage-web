import { useSyncExternalStore } from 'react'
import { AlertDialog } from 'radix-ui'
import { Toaster, toast } from 'sonner'
import {
  Alert02Icon,
  AlertCircleIcon,
  CheckmarkCircle02Icon,
  RefreshIcon,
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

let question: Question | undefined
let version = 0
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
  const show = tone === 'ok' ? toast.success : tone === 'warning' ? toast.warning : toast.error
  show(text, {
    duration: tone === 'ok' ? 4000 : 8000,
    action: action && { label: action.label, onClick: action.run },
  })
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
      <Toaster
        theme="dark"
        position="bottom-right"
        visibleToasts={3}
        // The right offset clears the map zoom column.
        offset={{ bottom: 20, right: 76 }}
        mobileOffset={{
          left: 16,
          right: 16,
          bottom: 'calc(76px + env(safe-area-inset-bottom))',
        }}
        icons={{
          success: <Icon icon={CheckmarkCircle02Icon} size={18} />,
          warning: <Icon icon={Alert02Icon} size={18} />,
          error: <Icon icon={AlertCircleIcon} size={18} />,
        }}
      />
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
            <span className="chainLoader" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <p className="muted">{label}</p>
          </>
        )}
      </div>
    </div>
  )
}
