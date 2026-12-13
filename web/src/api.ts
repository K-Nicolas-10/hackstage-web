import { Code, ConnectError, createClient } from '@connectrpc/connect'
import { createConnectTransport } from '@connectrpc/connect-web'
import { QueryClient, queryOptions } from '@tanstack/react-query'
import { AnalyticsService } from './gen/hackstage/v1/analytics_pb'
import { PrivacyService } from './gen/hackstage/v1/privacy_pb'
import { DemoService } from './gen/hackstage/v1/demo_pb'
import { AuthService } from './gen/hackstage/v1/auth_pb'
import { SiteService } from './gen/hackstage/v1/site_pb'
import { HistoryService } from './gen/hackstage/v1/history_pb'
import { LiveService } from './gen/hackstage/v1/live_pb'
import { LineupService, WrappedService } from './gen/hackstage/v1/wrapped_pb'

const transport = createConnectTransport({
  baseUrl: location.origin,
  interceptors: [
    (next) => async (req) => {
      try {
        return await next(req)
      } catch (e) {
        if (ConnectError.from(e).code === Code.Unauthenticated && location.pathname != '/login')
          location.replace('/login')
        throw e
      }
    },
  ],
})
export const analytics = createClient(AnalyticsService, transport)
export const privacy = createClient(PrivacyService, transport)
export const demoApi = createClient(DemoService, transport)
export const auth = createClient(AuthService, transport)
export const siteApi = createClient(SiteService, transport)
export const historyApi = createClient(HistoryService, transport)
export const live = createClient(LiveService, transport)
export const lineupApi = createClient(LineupService, transport)
export const wrappedApi = createClient(WrappedService, transport)
export const query = new QueryClient({
  defaultOptions: { queries: { retry: 1, structuralSharing: false } },
})
export const userOptions = queryOptions({
  queryKey: ['user'],
  queryFn: async () => (await auth.currentUser({})).user!,
  retry: false,
  staleTime: 30000,
})
export const siteOptions = queryOptions({
  queryKey: ['site'],
  queryFn: () => siteApi.getSite({}),
  staleTime: 10000,
})
// grouped is true when the dashboard shows groups of five instead of individual bracelets.
export function grouped(site: { eventMode: boolean; individuals: boolean }) {
  return site.eventMode && !site.individuals
}
export function message(e: unknown) {
  return e instanceof ConnectError
    ? e.rawMessage
    : e instanceof Error
      ? e.message
      : 'Something went wrong'
}
