import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRouter, RouterProvider } from '@tanstack/react-router'
import { MotionConfig } from 'motion/react'
import { routeTree } from './routeTree.gen'
import { query } from './api'
import { Feedback } from './feedback'
import './style.css'

const router = createRouter({ routeTree })
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
const EnergyMap =
  import.meta.env.MODE === 'energy' && location.pathname === '/live'
    ? lazy(() => import('./energy/Map'))
    : null
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={query}>
    <MotionConfig reducedMotion="user">
      {EnergyMap ? (
        <Suspense>
          <EnergyMap />
        </Suspense>
      ) : (
        <RouterProvider router={router} />
      )}
      <Feedback />
    </MotionConfig>
  </QueryClientProvider>,
)
