import { HugeiconsIcon } from '@hugeicons/react'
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
  active = false,
}: {
  icon: ComponentProps<typeof Icon>['icon']
  title: string
  onClick: () => void
  active?: boolean
}) {
  return (
    <Button
      type="button"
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
      Pulsefield
    </div>
  )
}
