import { createFileRoute } from '@tanstack/react-router'
import { Wrapped } from '@/wrapped/Wrapped'

export const Route = createFileRoute('/wrapped/$code_/energy')({
  component: () => <Wrapped live />,
  validateSearch: (s: Record<string, unknown>): { with?: string } =>
    typeof s.with === 'string' ? { with: s.with } : {},
})
