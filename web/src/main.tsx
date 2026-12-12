import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRouter, RouterProvider } from '@tanstack/react-router'
import { MotionConfig } from 'motion/react'
import { Tooltip } from 'radix-ui'
import { routeTree } from './routeTree.gen'
import { query } from './api'
import { Feedback } from './feedback'
import './style.css'

const router = createRouter({ routeTree, defaultViewTransition: true })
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
      <Tooltip.Provider delayDuration={400} skipDelayDuration={300}>
        {EnergyMap ? (
          <Suspense>
            <EnergyMap />
          </Suspense>
        ) : (
          <RouterProvider router={router} />
        )}
        <Feedback />
      </Tooltip.Provider>
    </MotionConfig>
  </QueryClientProvider>,
)
