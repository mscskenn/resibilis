export const workspaceHeader = 'X-ResiBilis-Workspace';
export const inviteTokenFormat = /^[A-Za-z0-9_-]{43}$/;

export type AuthenticatedWorkspaceSession = { authenticated: true; workspaceId: string; senderName?: string };
export type WorkspaceSession = { authenticated: false } | AuthenticatedWorkspaceSession;
