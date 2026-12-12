import { createRootRoute, Outlet, Link, useLocation, Navigate } from '@tanstack/react-router'
import { useQuery, useMutation } from '@tanstack/react-query'
import {
  MapsIcon,
  ChartHistogramIcon,
  Time01Icon,
  Settings02Icon,
  Logout03Icon,
  FireIcon,
} from '@hugeicons/core-free-icons'
import { Icon, Brand, Tool } from '@/common'
import { auth, userOptions, siteOptions, message } from '@/api'
export const Route = createRootRoute({
  component: Root,
  notFoundComponent: () => <Navigate to="/live" />,
})
function Root() {
  const path = useLocation({ select: (l) => l.pathname })
  const user = useQuery({ ...userOptions, enabled: path != '/login', refetchInterval: 60000 })
  // Energy peaks exist only in event mode. Demo mode has no PrivacyService.
  const site = useQuery({ ...siteOptions, enabled: !!user.data })
  const logout = useMutation({
    mutationFn: () => auth.logout({}),
    onSuccess: () => location.replace('/login'),
  })
  if (path === '/login') return <Outlet />
  if (!user.data)
    return <div className="center">{user.error ? message(user.error) : 'Connecting…'}</div>
  const admin = user.data.role === 'admin'
  if (!admin && path.startsWith('/setup')) return <Navigate to="/live" />
  return (
    <div className="app">
      <header>
        <Brand />
        <nav>
          <Link to="/live">
            <Icon icon={MapsIcon} />
            Live map
          </Link>
          <Link to="/replay">
            <Icon icon={Time01Icon} />
            Replay
          </Link>
          <Link to="/analytics">
            <Icon icon={ChartHistogramIcon} />
            Analytics
          </Link>
          {admin && site.data?.eventMode && (
            <Link to="/energy">
              <Icon icon={FireIcon} />
              Energy (test)
            </Link>
          )}
          {admin && (
            <Link to="/setup">
              <Icon icon={Settings02Icon} />
              Setup
            </Link>
          )}
        </nav>
        <div className="account">
          <b>{user.data.email.slice(0, 2).toUpperCase()}</b>
          <div>
            {user.data.email}
            <small>{user.data.role}</small>
          </div>
          <Tool title="Sign out" icon={Logout03Icon} onClick={() => logout.mutate()} />
        </div>
      </header>
      {logout.error && <p role="alert">{message(logout.error)}</p>}
      <Outlet />
    </div>
  )
}
