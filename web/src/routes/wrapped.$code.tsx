import { createFileRoute } from '@tanstack/react-router'
import { Wrapped } from '@/wrapped/Wrapped'

export const Route = createFileRoute('/wrapped/$code')({
  component: () => <Wrapped />,
  validateSearch: (s: Record<string, unknown>): { with?: string } =>
    typeof s.with === 'string' ? { with: s.with } : {},
})
