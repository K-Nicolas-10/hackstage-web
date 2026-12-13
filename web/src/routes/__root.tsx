import { createRootRoute, Outlet, Link, useLocation, Navigate } from '@tanstack/react-router'
import { useQuery, useMutation } from '@tanstack/react-query'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import {
  Activity01Icon,
  MapsIcon,
  ChartHistogramIcon,
  Time01Icon,
  Settings02Icon,
  Logout03Icon,
  MusicNote03Icon,
  ShoppingBag02Icon,
} from '@hugeicons/core-free-icons'
import { Icon, Brand, Tool } from '@/common'
import { auth, userOptions, message } from '@/api'
import { Status, notify } from '@/feedback'
import { StreamProvider } from '@/stream'
import { CommandPalette } from '@/palette'
import { Splash } from '@/splash'
const titles: Record<string, string> = {
  '/live': 'Live map',
  '/intelligence': 'Intelligence',
  '/replay': 'Replay',
  '/analytics': 'Analytics',
  '/lineup': 'Lineup',
  '/shop': 'Shop',
  '/setup': 'Site setup',
  '/participation': 'Bracelet handout',
  '/demo': 'Demo settings',
  '/login': 'Sign in',
}
function NavIndicator({ path }: { path: string }) {
  const bar = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const line = bar.current
    const nav = line?.parentElement
    if (!line || !nav) return
    function place() {
      const link = nav!.querySelector<HTMLElement>('a.active')
      line!.style.opacity = link ? '1' : '0'
      if (link)
        line!.style.transform =
          'translateX(' + link.offsetLeft + 'px) scaleX(' + link.offsetWidth + ')'
    }
    place()
    // The first placement must not slide in from the left edge.
    const ready = requestAnimationFrame(() => (line.dataset.ready = ''))
    const resize = new ResizeObserver(place)
    nav.querySelectorAll('a').forEach((a) => resize.observe(a))
    return () => {
      cancelAnimationFrame(ready)
      resize.disconnect()
    }
  }, [path])
  return <span ref={bar} className="navIndicator" aria-hidden="true" />
}

export const Route = createRootRoute({
  component: Root,
  notFoundComponent: () => <Navigate to="/live" />,
})
function Root() {
  const path = useLocation({ select: (l) => l.pathname })
  const sample = import.meta.env.MODE === 'energy' && path === '/intelligence'
  const user = useQuery({
    ...userOptions,
    enabled: !sample && path != '/login' && !/^\/wrapped(\/|$)/.test(path),
    refetchInterval: 60000,
  })
  const logout = useMutation({
    mutationFn: () => auth.logout({}),
    onSuccess: () => location.replace('/login'),
    onError: (e) => notify(message(e), 'error'),
  })
  const signOut = useCallback(() => logout.mutate(), [logout.mutate])
  useEffect(() => {
    if (/^\/wrapped(\/|$)/.test(path)) return
    document.title = (titles[path] ? titles[path] + ' · ' : '') + 'BPConnect'
  }, [path])
  if (sample) return <Outlet />
  const bare = path === '/login' || /^\/wrapped(\/|$)/.test(path)
  const splash = <Splash ready={bare || !!user.data || !!user.error} />
  if (bare)
    return (
      <>
        <Outlet />
        {splash}
      </>
    )
  if (!user.data)
    return (
      <>
        <div className="app">
          <Status label="Connecting…" error={user.error} retry={() => void user.refetch()} />
        </div>
        {splash}
      </>
    )
  const admin = user.data.role === 'admin'
  if (!admin && path.startsWith('/setup')) return <Navigate to="/live" />
  return (
    <>
      <StreamProvider>
        <div className="app">
          <header>
            <Brand />
            <nav>
              <Link to="/live">
                <Icon icon={MapsIcon} />
                Live map
              </Link>
              <Link to="/intelligence">
                <Icon icon={Activity01Icon} />
                Intelligence
              </Link>
              <Link to="/replay">
                <Icon icon={Time01Icon} />
                Replay
              </Link>
              <Link to="/analytics">
                <Icon icon={ChartHistogramIcon} />
                Analytics
              </Link>
              <Link to="/lineup">
                <Icon icon={MusicNote03Icon} />
                Lineup
              </Link>
              <Link to="/shop">
                <Icon icon={ShoppingBag02Icon} />
                Shop
              </Link>
              {admin && (
                <Link to="/setup">
                  <Icon icon={Settings02Icon} />
                  Setup
                </Link>
              )}
              <NavIndicator path={path} />
            </nav>
            <CommandPalette admin={admin} signOut={signOut} />
            <div className="account">
              <b>{user.data.email.slice(0, 2).toUpperCase()}</b>
              <div>
                {user.data.email}
                <small>{user.data.role}</small>
              </div>
              <Tool title="Sign out" icon={Logout03Icon} onClick={signOut} />
            </div>
          </header>
          <Outlet />
        </div>
      </StreamProvider>
      {splash}
    </>
  )
}
