export type PublicRoute = 'landing' | 'sign-in' | 'signed-out' | 'welcome';
export type SessionStatus = 'checking' | 'ready' | 'locked' | 'signed-out' | 'expired' | 'failed';
export type AccessScreen = 'checking' | 'workspace' | 'landing' | 'sign-in' | 'signed-out' | 'failed';

const ROUTE_PATHS: Record<PublicRoute, string> = {
  landing: '/',
  'sign-in': '/sign-in',
  'signed-out': '/signed-out',
  welcome: '/welcome',
};

const PATH_TO_ROUTE = new Map<string, PublicRoute>(
  (Object.entries(ROUTE_PATHS) as [PublicRoute, string][]).map(([route, path]) => [path, route]),
);

export function parseRoute(pathname: string, search = ''): PublicRoute {
  const params = new URLSearchParams(search);
  if (params.get('preview') === 'landing') return 'welcome';

  const normalized = pathname.replace(/\/+$/, '') || '/';
  return PATH_TO_ROUTE.get(normalized) ?? 'landing';
}

export function routePath(route: PublicRoute): string {
  return ROUTE_PATHS[route];
}

export function resolveAccessScreen({
  status,
  route,
  hasInvite,
}: {
  status: SessionStatus;
  route: PublicRoute;
  hasInvite: boolean;
}): AccessScreen {
  if (hasInvite && status !== 'ready') return 'sign-in';
  if (status === 'checking') return 'checking';
  if (status === 'ready') return route === 'welcome' ? 'landing' : 'workspace';
  if (status === 'expired') return 'sign-in';
  if (status === 'failed') return route === 'welcome' ? 'landing' : 'failed';
  if (status === 'signed-out') {
    if (route === 'sign-in') return 'sign-in';
    if (route === 'landing' || route === 'welcome') return 'landing';
    return 'signed-out';
  }
  if (route === 'sign-in') return 'sign-in';
  if (route === 'signed-out') return 'signed-out';
  return 'landing';
}
