import { init } from "@paralleldrive/cuid2";
import { encodeHexLowerCase } from "@oslojs/encoding";
import type { Env } from "../../env";
import { createDB, teamMembershipTable, teamRoleTable, TEAM_PERMISSIONS, SYSTEM_ROLES_ENUM, userTable } from "@pkg/db";
import { eq } from "drizzle-orm";

export const SESSION_COOKIE_NAME = "session";
export const MAX_SESSIONS_PER_USER = 5;
export const CURRENT_SESSION_VERSION = 1;

const createId = init({ length: 32 });
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_REFRESH_THRESHOLD_MS = 5 * 60 * 1000;

export type AuthenticationType = "password" | "google-oauth";

export type KVSessionUser = {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  role: string;
  emailVerified: Date | null;
  avatar: string | null;
  createdAt: Date;
  updatedAt: Date;
  currentCredits: number;
  lastCreditRefreshAt: Date | null;
};

export type KVSession = {
  id: string;
  userId: string;
  expiresAt: number;
  createdAt: number;
  version: number;

  user: KVSessionUser & { initials?: string };
  authenticationType?: AuthenticationType;

  country?: string;
  city?: string;
  continent?: string;
  ip?: string | null;
  userAgent?: string | null;

  teams?: {
    id: string;
    name: string;
    role: { id: string; name: string; isSystemRole: boolean };
    permissions: string[];
  }[];

  selectedTeam?: string;
  locale?: string;
};

export function getSessionKey(userId: string, sessionId: string) {
  return `session:${userId}:${sessionId}`;
}

export function encodeSessionCookie(userId: string, token: string) {
  return `${userId}:${token}`;
}

export function decodeSessionCookie(cookieValue: string): { userId: string; token: string } | null {
  const parts = cookieValue.split(":");
  if (parts.length !== 2) return null;
  return { userId: parts[0]!, token: parts[1]! };
}

export function generateSessionToken() {
  return createId();
}

export async function generateSessionId(token: string) {
  const hashBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return encodeHexLowerCase(new Uint8Array(hashBuffer));
}

export function getInitials(fullName: string) {
  const words = fullName
    .split(" ")
    .map((w) => w.trim())
    .filter(Boolean);
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? words[words.length - 1]?.[0] ?? "" : "";
  return (first + last).toUpperCase();
}

export function getRequestIP(req: Request): string | null {
  const direct = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for");
  if (!direct) return null;
  return direct.split(",")[0]?.trim() ?? null;
}

export async function getUserFromDB(params: { env: Env; userId: string }): Promise<KVSessionUser | null> {
  if (!params.env.DB) return null;
  const db = createDB({ DB: params.env.DB });

  const user = await db.query.userTable.findFirst({
    where: eq(userTable.id, params.userId),
    columns: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      emailVerified: true,
      avatar: true,
      createdAt: true,
      updatedAt: true,
      currentCredits: true,
      lastCreditRefreshAt: true,
    },
  });

  if (!user) return null;
  return {
    ...user,
    email: user.email ?? null,
    emailVerified: user.emailVerified ?? null,
    avatar: user.avatar ?? null,
    lastCreditRefreshAt: user.lastCreditRefreshAt ?? null,
  };
}

export async function getUserTeamsWithPermissions(params: { env: Env; userId: string }): Promise<KVSession["teams"]> {
  if (!params.env.DB) return [];
  const db = createDB({ DB: params.env.DB });

  const memberships = await db.query.teamMembershipTable.findMany({
    where: eq(teamMembershipTable.userId, params.userId),
    with: { team: true },
  });

  return await Promise.all(
    memberships.map(async (membership) => {
      let roleName = "";
      let permissions: string[] = [];

      if (membership.isSystemRole) {
        roleName = membership.roleId;
        if (membership.roleId === SYSTEM_ROLES_ENUM.OWNER || membership.roleId === SYSTEM_ROLES_ENUM.ADMIN) {
          permissions = Object.values(TEAM_PERMISSIONS);
        } else if (membership.roleId === SYSTEM_ROLES_ENUM.MEMBER) {
          permissions = [
            TEAM_PERMISSIONS.ACCESS_DASHBOARD,
            TEAM_PERMISSIONS.CREATE_COMPONENTS,
            TEAM_PERMISSIONS.EDIT_COMPONENTS,
          ];
        } else if (membership.roleId === SYSTEM_ROLES_ENUM.GUEST) {
          permissions = [TEAM_PERMISSIONS.ACCESS_DASHBOARD];
        }
      } else {
        const role = await db.query.teamRoleTable.findFirst({
          where: eq(teamRoleTable.id, membership.roleId),
        });
        if (role) {
          roleName = role.name;
          permissions = (role.permissions ?? []) as string[];
        }
      }

      const team = Array.isArray(membership.team) ? membership.team[0] : membership.team;

      return {
        id: membership.teamId,
        name: team?.name ?? "",
        role: {
          id: membership.roleId,
          name: roleName,
          isSystemRole: !!membership.isSystemRole,
        },
        permissions,
      };
    })
  );
}

export async function getKVSession(params: { env: Env; sessionId: string; userId: string }): Promise<KVSession | null> {
  if (!params.env.KV) throw new Error("KV binding is missing");
  const raw = await params.env.KV.get(getSessionKey(params.userId, params.sessionId));
  if (!raw) return null;
  const session = JSON.parse(raw) as KVSession;

  if (session?.user?.createdAt) session.user.createdAt = new Date(session.user.createdAt);
  if (session?.user?.updatedAt) session.user.updatedAt = new Date(session.user.updatedAt);
  if (session?.user?.lastCreditRefreshAt) session.user.lastCreditRefreshAt = new Date(session.user.lastCreditRefreshAt);
  if (session?.user?.emailVerified) session.user.emailVerified = new Date(session.user.emailVerified);

  return session;
}

export async function deleteKVSession(params: { env: Env; sessionId: string; userId: string }) {
  if (!params.env.KV) throw new Error("KV binding is missing");
  await params.env.KV.delete(getSessionKey(params.userId, params.sessionId));
}

export async function getAllSessionIdsOfUser(params: { env: Env; userId: string }) {
  if (!params.env.KV) throw new Error("KV binding is missing");
  const sessions = await params.env.KV.list({ prefix: getSessionKey(params.userId, "") });
  return sessions.keys.map((session) => ({
    key: session.name,
    absoluteExpiration: session.expiration ? new Date(session.expiration * 1000) : undefined,
  }));
}

export async function deleteAllSessionsOfUser(params: { env: Env; userId: string }) {
  const sessions = await getAllSessionIdsOfUser(params);
  for (const item of sessions) {
    await params.env.KV?.delete(item.key);
  }
}

export async function createKVSession(params: {
  env: Env;
  request: Request;
  sessionId: string;
  userId: string;
  expiresAt: Date;
  user: KVSessionUser;
  authenticationType?: AuthenticationType;
  teams: KVSession["teams"];
  selectedTeam?: string;
}): Promise<KVSession> {
  if (!params.env.KV) throw new Error("KV binding is missing");

  const existingSessions = await getAllSessionIdsOfUser({ env: params.env, userId: params.userId });
  if (existingSessions.length >= MAX_SESSIONS_PER_USER) {
    const sessionsToDelete = existingSessions.length - MAX_SESSIONS_PER_USER + 1;
    const sorted = [...existingSessions].sort((a, b) => {
      if (!a.absoluteExpiration) return -1;
      if (!b.absoluteExpiration) return 1;
      return a.absoluteExpiration.getTime() - b.absoluteExpiration.getTime();
    });

    for (let i = 0; i < sessionsToDelete; i++) {
      const key = sorted[i]?.key;
      if (!key) continue;
      const sessionId = key.split(":")[2];
      if (!sessionId) continue;
      await deleteKVSession({ env: params.env, sessionId, userId: params.userId });
    }
  }

  const cf = (params.request as unknown as { cf?: { country?: string; city?: string; continent?: string } }).cf;
  const session: KVSession = {
    id: params.sessionId,
    userId: params.userId,
    expiresAt: params.expiresAt.getTime(),
    createdAt: Date.now(),
    version: CURRENT_SESSION_VERSION,
    country: cf?.country,
    city: cf?.city,
    continent: cf?.continent,
    ip: getRequestIP(params.request),
    userAgent: params.request.headers.get("user-agent"),
    user: {
      ...params.user,
      initials: getInitials(`${params.user.firstName ?? ""} ${params.user.lastName ?? ""}`.trim()),
    },
    authenticationType: params.authenticationType,
    teams: params.teams,
    selectedTeam: params.selectedTeam,
  };

  await params.env.KV.put(getSessionKey(params.userId, params.sessionId), JSON.stringify(session), {
    expirationTtl: Math.floor((params.expiresAt.getTime() - Date.now()) / 1000),
  });

  return session;
}

export async function updateKVSession(params: {
  env: Env;
  sessionId: string;
  userId: string;
  expiresAtOrUpdates?: Date | { locale?: string };
  userData?: KVSessionUser;
  teams?: KVSession["teams"];
}): Promise<KVSession | null> {
  const session = await getKVSession({ env: params.env, sessionId: params.sessionId, userId: params.userId });
  if (!session) return null;

  let expiresAt: Date;
  let updates: { locale?: string } = {};

  if (params.expiresAtOrUpdates instanceof Date) {
    expiresAt = params.expiresAtOrUpdates;
  } else if (params.expiresAtOrUpdates && typeof params.expiresAtOrUpdates === "object") {
    updates = params.expiresAtOrUpdates;
    expiresAt = new Date(session.expiresAt);
  } else {
    expiresAt = new Date(session.expiresAt);
  }

  const updatedUser = params.userData ?? (await getUserFromDB({ env: params.env, userId: params.userId }));
  if (!updatedUser) return null;
  const teams = params.teams ?? (await getUserTeamsWithPermissions({ env: params.env, userId: params.userId }));

  const updatedSession: KVSession = {
    ...session,
    version: CURRENT_SESSION_VERSION,
    expiresAt: expiresAt.getTime(),
    user: {
      ...updatedUser,
      initials: getInitials(`${updatedUser.firstName ?? ""} ${updatedUser.lastName ?? ""}`.trim()),
    },
    teams,
    ...(updates.locale ? { locale: updates.locale } : {}),
  };

  if (!params.env.KV) throw new Error("KV binding is missing");
  await params.env.KV.put(getSessionKey(params.userId, params.sessionId), JSON.stringify(updatedSession), {
    expirationTtl: Math.floor((expiresAt.getTime() - Date.now()) / 1000),
  });

  return updatedSession;
}

export async function updateKVSessionSelectedTeam(params: {
  env: Env;
  sessionId: string;
  userId: string;
  selectedTeam: string | undefined;
}): Promise<KVSession | null> {
  const session = await getKVSession({ env: params.env, sessionId: params.sessionId, userId: params.userId });
  if (!session) return null;

  const remainingTtl = Math.floor((session.expiresAt - Date.now()) / 1000);
  if (remainingTtl <= 0) return null;

  const updatedSession: KVSession = { ...session, selectedTeam: params.selectedTeam };
  if (!params.env.KV) throw new Error("KV binding is missing");
  await params.env.KV.put(getSessionKey(params.userId, params.sessionId), JSON.stringify(updatedSession), {
    expirationTtl: remainingTtl,
  });
  return updatedSession;
}

export async function updateAllSessionsOfUser(params: { env: Env; userId: string }) {
  const sessions = await getAllSessionIdsOfUser({ env: params.env, userId: params.userId });
  const newUserData = await getUserFromDB({ env: params.env, userId: params.userId });
  if (!newUserData) return;
  const teams = await getUserTeamsWithPermissions({ env: params.env, userId: params.userId });

  for (const sessionObj of sessions) {
    const sessionId = sessionObj.key.split(":")[2];
    if (!sessionId) continue;
    if (sessionObj.absoluteExpiration && sessionObj.absoluteExpiration.getTime() > Date.now()) {
      await updateKVSession({
        env: params.env,
        sessionId,
        userId: params.userId,
        expiresAtOrUpdates: sessionObj.absoluteExpiration,
        userData: newUserData,
        teams,
      });
    }
  }
}

export async function createAndStoreSession(params: {
  env: Env;
  request: Request;
  userId: string;
  authenticationType?: AuthenticationType;
}): Promise<{ token: string; session: KVSession; expiresAt: Date }> {
  const token = generateSessionToken();
  const sessionId = await generateSessionId(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  const user = await getUserFromDB({ env: params.env, userId: params.userId });
  if (!user) throw new Error("User not found");
  const teams = await getUserTeamsWithPermissions({ env: params.env, userId: params.userId });

  const session = await createKVSession({
    env: params.env,
    request: params.request,
    sessionId,
    userId: params.userId,
    expiresAt,
    user,
    authenticationType: params.authenticationType,
    teams,
    selectedTeam: teams?.length ? teams[0]?.id : undefined,
  });

  return { token, session, expiresAt };
}

export async function validateSessionToken(params: {
  env: Env;
  request: Request;
  token: string;
  userId: string;
}): Promise<KVSession | null> {
  const sessionId = await generateSessionId(params.token);
  const session = await getKVSession({ env: params.env, sessionId, userId: params.userId });
  if (!session) return null;

  if (Date.now() >= session.expiresAt) {
    await deleteKVSession({ env: params.env, sessionId, userId: params.userId });
    return null;
  }

  if (!session.version || session.version !== CURRENT_SESSION_VERSION) {
    const updated = await updateKVSession({
      env: params.env,
      sessionId,
      userId: params.userId,
      expiresAtOrUpdates: new Date(session.expiresAt),
    });
    return updated;
  }

  const sessionAge = Date.now() - (session.createdAt || Date.now());
  const needsRefresh = sessionAge > SESSION_REFRESH_THRESHOLD_MS;

  if (needsRefresh) {
    const freshUserData = await getUserFromDB({ env: params.env, userId: params.userId });
    if (!freshUserData) return null;

    session.user = {
      ...freshUserData,
      initials: getInitials(`${freshUserData.firstName ?? ""} ${freshUserData.lastName ?? ""}`.trim()),
    };

    session.createdAt = Date.now();
    if (params.env.KV) {
      await params.env.KV.put(getSessionKey(params.userId, sessionId), JSON.stringify(session), {
        expirationTtl: Math.floor((session.expiresAt - Date.now()) / 1000),
      });
    }
  } else {
    session.user.initials = getInitials(`${session.user.firstName ?? ""} ${session.user.lastName ?? ""}`.trim());
  }

  return session;
}
