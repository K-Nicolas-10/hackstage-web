import { HugeiconsIcon } from '@hugeicons/react'
import { Popover } from 'radix-ui'
import { Button } from '@/components/ui/button'
import type { ComponentProps } from 'react'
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
      <svg width="35" height="32" viewBox="0 0 35 32" aria-hidden="true">
        <path
          d="M2 19h4l5-12 1 19 7-23-1 25 6-20 1 11h7"
          fill="none"
          stroke="currentColor"
          strokeLinejoin="round"
          strokeWidth="3.3"
          strokeLinecap="round"
        />
      </svg>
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
