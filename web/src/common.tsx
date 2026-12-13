import { HugeiconsIcon } from '@hugeicons/react'
import { Popover } from 'radix-ui'
import { Button } from '@/components/ui/button'
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { animate } from 'motion/react'
import logo from '@/logo.svg'
export function Icon({
  icon,
  size = 19,
}: {
  icon: ComponentProps<typeof HugeiconsIcon>['icon']
  size?: number
}) {
  return <HugeiconsIcon icon={icon} size={size} strokeWidth={1.8} />
}
export function Tool({
  icon,
  title,
  onClick,
  active,
}: {
  icon: ComponentProps<typeof Icon>['icon']
  title: string
  onClick: () => void
  active?: boolean
}) {
  return (
    <Button
      type="button"
      aria-expanded={active}
      aria-label={title}
      title={title}
      size="icon"
      variant="ghost"
      className={active ? 'text-primary' : ''}
      onClick={onClick}
    >
      <Icon icon={icon} />
    </Button>
  )
}
export function Brand() {
  return (
    <div className="brand">
      <img src={logo} alt="" />
      BPConnect
    </div>
  )
}

export function MapPopover({
  label,
  trigger,
  children,
  className,
  open,
  onOpenChange,
}: Pick<ComponentProps<typeof Popover.Root>, 'open' | 'onOpenChange' | 'children'> & {
  label: string
  trigger: React.ReactElement
  className: string
}) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={label}
          align="end"
          sideOffset={10}
          collisionPadding={10}
          className={'glass mapPopover ' + className}
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Count glides between numeric values. It shows other values, such as "<5", at once. */
export function Count({ value }: { value: number | string }) {
  const [shown, setShown] = useState(value)
  const current = useRef(value)
  useEffect(() => {
    const from = current.current
    if (typeof value !== 'number' || typeof from !== 'number' || from === value || still()) {
      current.current = value
      setShown(value)
      return
    }
    const controls = animate(from, value, {
      duration: 0.6,
      ease: [0.23, 1, 0.32, 1],
      onUpdate: (v) => {
        current.current = Math.round(v)
        setShown(Math.round(v))
      },
    })
    return () => controls.stop()
  }, [value])
  return <>{typeof shown === 'number' ? shown.toLocaleString() : shown}</>
}

/** Trend draws recent samples as a sparkline with a rising or falling arrow. */
export function Trend({ samples, label }: { samples: number[]; label: string }) {
  if (samples.length < 3) return null
  const max = Math.max(1, ...samples)
  const points = samples
    .map(
      (v, i) =>
        ((i / (samples.length - 1)) * 48).toFixed(1) + ',' + (15 - (v / max) * 13).toFixed(1),
    )
    .join(' ')
  const change = samples[samples.length - 1] - samples[Math.max(0, samples.length - 31)]
  const direction = change > 0 ? 'rising' : change < 0 ? 'falling' : 'steady'
  return (
    <span className={'trend ' + direction} role="img" aria-label={label + ' ' + direction}>
      <svg viewBox="0 0 48 16" aria-hidden="true">
        <polyline points={points} />
      </svg>
      <i aria-hidden="true">{change > 0 ? '↑' : change < 0 ? '↓' : '→'}</i>
    </span>
  )
}
