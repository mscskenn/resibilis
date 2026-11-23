export const workspaceHeader = 'X-ResiBilis-Workspace';
export const inviteTokenFormat = /^[A-Za-z0-9_-]{43}$/;

export type WorkspaceSession = { authenticated: false } | { authenticated: true; workspaceId: string };
