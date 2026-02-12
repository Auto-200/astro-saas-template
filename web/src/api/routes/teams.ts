import { Hono } from "hono";
import { z } from "zod";
import { and, count, eq, isNull } from "drizzle-orm";
import {
  createDB,
  SYSTEM_ROLES_ENUM,
  TEAM_PERMISSIONS,
  teamInvitationTable,
  teamMembershipTable,
  teamRoleTable,
  teamTable,
  userTable,
} from "@pkg/db";
import { createId } from "@paralleldrive/cuid2";

import type { Env } from "../../env";
import { requireSession } from "../lib/require-session";
import { requireTeamPermission } from "../lib/team-auth";
import { updateAllSessionsOfUser, updateKVSessionSelectedTeam } from "../lib/session";
import { HTTPException } from "hono/http-exception";
import { sendTeamInvitationEmail } from "../lib/email";
import { checkRateLimit } from "../lib/rate-limit";
import { getPreferredLocale } from "../../lib/i18n";

const MAX_TEAMS_CREATED_PER_USER = 3;
const MAX_TEAMS_JOINED_PER_USER = 10;

export const teamsApi = new Hono<{ Bindings: Env }>();

function requireDB(env: Env) {
  if (!env.DB) throw new Error("DB not configured");
  return createDB({ DB: env.DB });
}

function requireVerifiedEmail(session: Awaited<ReturnType<typeof requireSession>>) {
  if (!session.user.emailVerified) throw new HTTPException(403, { message: "Please verify your email first" });
  return session;
}

const createTeamSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().max(1000).optional(),
  avatarUrl: z.string().max(600).optional(),
});

teamsApi.post("/api/teams", async (c) => {
  const session = requireVerifiedEmail(await requireSession(c));
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: "teams:create", limit: 10, windowSeconds: 3600 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }
  const db = requireDB(c.env);

  const body = await c.req.json().catch(() => null);
  const parsed = createTeamSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const ownedTeamsCount = await db
    .select({ value: count() })
    .from(teamMembershipTable)
    .where(
      and(
        eq(teamMembershipTable.userId, session.userId),
        eq(teamMembershipTable.roleId, SYSTEM_ROLES_ENUM.OWNER),
        eq(teamMembershipTable.isSystemRole, 1)
      )
    );

  const teamsOwned = ownedTeamsCount[0]?.value || 0;
  if (teamsOwned >= MAX_TEAMS_CREATED_PER_USER) {
    return c.json({ error: `You have reached the limit of ${MAX_TEAMS_CREATED_PER_USER} teams you can create.` }, 403);
  }

  const [team] = await db
    .insert(teamTable)
    .values({
      name: parsed.data.name,
      description: parsed.data.description,
      avatarUrl: parsed.data.avatarUrl,
      creditBalance: 0,
    })
    .returning();

  if (!team) return c.json({ error: "Could not create team" }, 500);

  await db.insert(teamMembershipTable).values({
    teamId: team.id,
    userId: session.userId,
    roleId: SYSTEM_ROLES_ENUM.OWNER,
    isSystemRole: 1,
    invitedBy: session.userId,
    invitedAt: new Date(),
    joinedAt: new Date(),
    isActive: 1,
  });

  await db.insert(teamRoleTable).values({
    teamId: team.id,
    name: "Editor",
    description: "Can edit team content",
    permissions: [
      TEAM_PERMISSIONS.ACCESS_DASHBOARD,
      TEAM_PERMISSIONS.CREATE_COMPONENTS,
      TEAM_PERMISSIONS.EDIT_COMPONENTS,
    ],
    isEditable: 1,
  });

  await updateAllSessionsOfUser({ env: c.env, userId: session.userId });

  return c.json({ teamId: team.id, name: team.name });
});

teamsApi.get("/api/teams", async (c) => {
  const session = await requireSession(c);
  const db = requireDB(c.env);

  const memberships = await db.query.teamMembershipTable.findMany({
    where: eq(teamMembershipTable.userId, session.userId),
    with: { team: true },
  });

  if (memberships.length > MAX_TEAMS_JOINED_PER_USER) {
    console.warn(
      `User ${session.userId} has exceeded maximum teams: ${memberships.length}/${MAX_TEAMS_JOINED_PER_USER}`
    );
  }

  const teams = memberships.map((m) => (Array.isArray(m.team) ? m.team[0] : m.team)).filter(Boolean);
  return c.json({ teams });
});

teamsApi.get("/api/teams/:teamId", async (c) => {
  const session = await requireSession(c);
  const teamId = c.req.param("teamId");
  requireTeamPermission({ session, teamId, permission: TEAM_PERMISSIONS.ACCESS_DASHBOARD });

  const db = requireDB(c.env);
  const team = await db.query.teamTable.findFirst({ where: eq(teamTable.id, teamId) });
  if (!team) return c.json({ error: "Team not found" }, 404);

  return c.json({ team });
});

const updateTeamSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().max(1000).optional(),
  avatarUrl: z.string().max(600).optional(),
  billingEmail: z.string().email().optional(),
  settings: z.string().max(10000).optional(),
});

teamsApi.patch("/api/teams/:teamId", async (c) => {
  const session = await requireSession(c);
  const teamId = c.req.param("teamId");
  requireTeamPermission({ session, teamId, permission: TEAM_PERMISSIONS.EDIT_TEAM_SETTINGS });

  const body = await c.req.json().catch(() => null);
  const parsed = updateTeamSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);
  await db.update(teamTable).set(parsed.data).where(eq(teamTable.id, teamId));

  const members = await db.query.teamMembershipTable.findMany({
    where: eq(teamMembershipTable.teamId, teamId),
    columns: { userId: true },
  });
  for (const member of members) {
    await updateAllSessionsOfUser({ env: c.env, userId: member.userId });
  }

  return c.json({ ok: true });
});

teamsApi.delete("/api/teams/:teamId", async (c) => {
  const session = await requireSession(c);
  const teamId = c.req.param("teamId");
  requireTeamPermission({ session, teamId, permission: TEAM_PERMISSIONS.DELETE_TEAM });
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: `teams:${teamId}:delete`, limit: 5, windowSeconds: 3600 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }

  const db = requireDB(c.env);

  const memberships = await db.query.teamMembershipTable.findMany({
    where: eq(teamMembershipTable.teamId, teamId),
    columns: { userId: true },
  });
  const userIds = [...new Set(memberships.map((m) => m.userId))];

  await db.delete(teamInvitationTable).where(eq(teamInvitationTable.teamId, teamId));
  await db.delete(teamMembershipTable).where(eq(teamMembershipTable.teamId, teamId));
  await db.delete(teamRoleTable).where(eq(teamRoleTable.teamId, teamId));
  await db.delete(teamTable).where(eq(teamTable.id, teamId));

  for (const userId of userIds) {
    await updateAllSessionsOfUser({ env: c.env, userId });
  }

  return c.json({ ok: true });
});

teamsApi.post("/api/teams/:teamId/select", async (c) => {
  const session = await requireSession(c);
  const teamId = c.req.param("teamId");
  requireTeamPermission({ session, teamId, permission: TEAM_PERMISSIONS.ACCESS_DASHBOARD });

  await updateKVSessionSelectedTeam({
    env: c.env,
    sessionId: session.id,
    userId: session.userId,
    selectedTeam: teamId,
  });

  return c.json({ ok: true });
});

const inviteSchema = z.object({
  email: z.string().email(),
  roleId: z.string().min(1),
  isSystemRole: z.boolean().optional().default(true),
});

teamsApi.post("/api/teams/:teamId/invitations", async (c) => {
  const session = requireVerifiedEmail(await requireSession(c));
  const teamId = c.req.param("teamId");
  requireTeamPermission({ session, teamId, permission: TEAM_PERMISSIONS.INVITE_MEMBERS });
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: `teams:${teamId}:invite`, limit: 50, windowSeconds: 3600 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }

  const body = await c.req.json().catch(() => null);
  const parsed = inviteSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);
  const team = await db.query.teamTable.findFirst({ where: eq(teamTable.id, teamId) });
  if (!team) return c.json({ error: "Team not found" }, 404);
  const teamName = team.name || "Team";
  const inviterName =
    `${session.user.firstName ?? ""} ${session.user.lastName ?? ""}`.trim() ||
    session.user.email ||
    "Team Owner";

  const existingUser = await db.query.userTable.findFirst({
    where: eq(userTable.email, parsed.data.email),
  });

  if (existingUser) {
    const existingMembership = await db.query.teamMembershipTable.findFirst({
      where: and(eq(teamMembershipTable.teamId, teamId), eq(teamMembershipTable.userId, existingUser.id)),
    });
    if (existingMembership) return c.json({ error: "User is already a member of this team" }, 409);

    const teamsCountResult = await db.select({ value: count() }).from(teamMembershipTable).where(eq(teamMembershipTable.userId, existingUser.id));
    const teamsJoined = teamsCountResult[0]?.value || 0;
    if (teamsJoined >= MAX_TEAMS_JOINED_PER_USER) {
      return c.json({ error: `This user has reached the limit of ${MAX_TEAMS_JOINED_PER_USER} teams they can join.` }, 403);
    }

    await db.insert(teamMembershipTable).values({
      teamId,
      userId: existingUser.id,
      roleId: parsed.data.roleId,
      isSystemRole: parsed.data.isSystemRole ? 1 : 0,
      invitedBy: session.userId,
      invitedAt: new Date(),
      joinedAt: new Date(),
      isActive: 1,
    });

    await updateAllSessionsOfUser({ env: c.env, userId: existingUser.id });
    return c.json({ ok: true, userJoined: true, userId: existingUser.id });
  }

  const token = createId();
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 7);

  const existingInvitation = await db.query.teamInvitationTable.findFirst({
    where: and(eq(teamInvitationTable.teamId, teamId), eq(teamInvitationTable.email, parsed.data.email)),
  });

  const preferredLocale = getPreferredLocale(c.req.raw);

  if (existingInvitation) {
    await db
      .update(teamInvitationTable)
      .set({
        roleId: parsed.data.roleId,
        isSystemRole: parsed.data.isSystemRole ? 1 : 0,
        token,
        expiresAt,
        invitedBy: session.userId,
        acceptedAt: null,
        acceptedBy: null,
        updatedAt: new Date(),
      })
      .where(eq(teamInvitationTable.id, existingInvitation.id));

    await sendTeamInvitationEmail({
      env: c.env,
      email: parsed.data.email,
      invitationToken: token,
      teamName,
      inviterName,
      locale: preferredLocale,
    });
    return c.json({ ok: true, invitationSent: true, invitationId: existingInvitation.id });
  }

  const [invitation] = await db
    .insert(teamInvitationTable)
    .values({
      teamId,
      email: parsed.data.email,
      roleId: parsed.data.roleId,
      isSystemRole: parsed.data.isSystemRole ? 1 : 0,
      token,
      invitedBy: session.userId,
      expiresAt,
    })
    .returning();

  if (!invitation) return c.json({ error: "Could not create invitation" }, 500);

  await sendTeamInvitationEmail({
    env: c.env,
    email: parsed.data.email,
    invitationToken: token,
    teamName,
    inviterName,
    locale: preferredLocale,
  });
  return c.json({ ok: true, invitationSent: true, invitationId: invitation.id });
});

const acceptInviteSchema = z.object({ token: z.string().min(1) });

teamsApi.post("/api/teams/invitations/accept", async (c) => {
  const session = await requireSession(c);
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: "teams:invite:accept", limit: 30, windowSeconds: 3600 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }
  const body = await c.req.json().catch(() => null);
  const parsed = acceptInviteSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);
  const invitation = await db.query.teamInvitationTable.findFirst({
    where: eq(teamInvitationTable.token, parsed.data.token),
  });
  if (!invitation) return c.json({ error: "Invitation not found" }, 404);

  if (invitation.expiresAt && new Date(invitation.expiresAt) < new Date()) {
    return c.json({ error: "Invitation has expired" }, 400);
  }

  if (invitation.acceptedAt) return c.json({ error: "Invitation has already been accepted" }, 409);
  if (session.user.email !== invitation.email) return c.json({ error: "This invitation is for a different email address" }, 403);

  const existingMembership = await db.query.teamMembershipTable.findFirst({
    where: and(eq(teamMembershipTable.teamId, invitation.teamId), eq(teamMembershipTable.userId, session.userId)),
  });

  await db
    .update(teamInvitationTable)
    .set({ acceptedAt: new Date(), acceptedBy: session.userId, updatedAt: new Date() })
    .where(eq(teamInvitationTable.id, invitation.id));

  if (existingMembership) return c.json({ error: "You are already a member of this team" }, 409);

  const teamsCountResult = await db.select({ value: count() }).from(teamMembershipTable).where(eq(teamMembershipTable.userId, session.userId));
  const teamsJoined = teamsCountResult[0]?.value || 0;
  if (teamsJoined >= MAX_TEAMS_JOINED_PER_USER) {
    return c.json({ error: `You have reached the limit of ${MAX_TEAMS_JOINED_PER_USER} teams you can join.` }, 403);
  }

  await db.insert(teamMembershipTable).values({
    teamId: invitation.teamId,
    userId: session.userId,
    roleId: invitation.roleId,
    isSystemRole: Number(invitation.isSystemRole),
    invitedBy: invitation.invitedBy,
    invitedAt: invitation.createdAt ? new Date(invitation.createdAt) : new Date(),
    joinedAt: new Date(),
    isActive: 1,
  });

  await updateAllSessionsOfUser({ env: c.env, userId: session.userId });
  return c.json({ ok: true, teamId: invitation.teamId });
});

teamsApi.get("/api/teams/invitations/pending", async (c) => {
  const session = await requireSession(c);
  const db = requireDB(c.env);

  const invitations = await db.query.teamInvitationTable.findMany({
    where: and(
      session.user.email ? eq(teamInvitationTable.email, session.user.email) : undefined,
      isNull(teamInvitationTable.acceptedAt)
    ),
    with: {
      team: { columns: { id: true, name: true, avatarUrl: true } },
      invitedByUser: { columns: { id: true, firstName: true, lastName: true, email: true, avatar: true } },
    },
  });

  return c.json({
    invitations: invitations.map((inv) => ({
      id: inv.id,
      token: inv.token,
      teamId: inv.teamId,
      team: {
        id: (Array.isArray(inv.team) ? inv.team[0]?.id : inv.team?.id) || "",
        name: (Array.isArray(inv.team) ? inv.team[0]?.name : inv.team?.name) || "",
        avatarUrl: (Array.isArray(inv.team) ? inv.team[0]?.avatarUrl : inv.team?.avatarUrl) || null,
      },
      roleId: inv.roleId,
      isSystemRole: Boolean(inv.isSystemRole),
      createdAt: new Date(inv.createdAt),
      expiresAt: inv.expiresAt ? new Date(inv.expiresAt) : null,
      invitedBy: {
        id: (Array.isArray(inv.invitedByUser) ? inv.invitedByUser[0]?.id : inv.invitedByUser?.id) || "",
        firstName: (Array.isArray(inv.invitedByUser) ? inv.invitedByUser[0]?.firstName : inv.invitedByUser?.firstName) || null,
        lastName: (Array.isArray(inv.invitedByUser) ? inv.invitedByUser[0]?.lastName : inv.invitedByUser?.lastName) || null,
        email: (Array.isArray(inv.invitedByUser) ? inv.invitedByUser[0]?.email : inv.invitedByUser?.email) || "",
        avatar: (Array.isArray(inv.invitedByUser) ? inv.invitedByUser[0]?.avatar : inv.invitedByUser?.avatar) || null,
      },
    })),
  });
});

teamsApi.get("/api/teams/:teamId/invitations", async (c) => {
  const session = await requireSession(c);
  const teamId = c.req.param("teamId");
  requireTeamPermission({ session, teamId, permission: TEAM_PERMISSIONS.INVITE_MEMBERS });

  const db = requireDB(c.env);
  const invitations = await db.query.teamInvitationTable.findMany({
    where: and(eq(teamInvitationTable.teamId, teamId), isNull(teamInvitationTable.acceptedAt)),
    with: {
      invitedByUser: {
        columns: { id: true, firstName: true, lastName: true, email: true, avatar: true },
      },
    },
  });

  return c.json({
    invitations: invitations.map((inv) => ({
      id: inv.id,
      email: inv.email,
      roleId: inv.roleId,
      isSystemRole: Boolean(inv.isSystemRole),
      createdAt: new Date(inv.createdAt),
      expiresAt: inv.expiresAt ? new Date(inv.expiresAt) : null,
      invitedBy: {
        id: (Array.isArray(inv.invitedByUser) ? inv.invitedByUser[0]?.id : inv.invitedByUser?.id) || "",
        firstName: (Array.isArray(inv.invitedByUser) ? inv.invitedByUser[0]?.firstName : inv.invitedByUser?.firstName) || null,
        lastName: (Array.isArray(inv.invitedByUser) ? inv.invitedByUser[0]?.lastName : inv.invitedByUser?.lastName) || null,
        email: (Array.isArray(inv.invitedByUser) ? inv.invitedByUser[0]?.email : inv.invitedByUser?.email) || "",
        avatar: (Array.isArray(inv.invitedByUser) ? inv.invitedByUser[0]?.avatar : inv.invitedByUser?.avatar) || null,
      },
    })),
  });
});

teamsApi.delete("/api/teams/invitations/:invitationId", async (c) => {
  const session = await requireSession(c);
  const invitationId = c.req.param("invitationId");
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: "teams:invite:cancel", limit: 60, windowSeconds: 3600 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }
  const db = requireDB(c.env);

  const invitation = await db.query.teamInvitationTable.findFirst({
    where: eq(teamInvitationTable.id, invitationId),
  });
  if (!invitation) return c.json({ error: "Invitation not found" }, 404);

  requireTeamPermission({ session, teamId: invitation.teamId, permission: TEAM_PERMISSIONS.INVITE_MEMBERS });
  await db.delete(teamInvitationTable).where(eq(teamInvitationTable.id, invitationId));
  return c.json({ ok: true });
});

teamsApi.get("/api/teams/:teamId/members", async (c) => {
  const session = await requireSession(c);
  const teamId = c.req.param("teamId");
  requireTeamPermission({ session, teamId, permission: TEAM_PERMISSIONS.ACCESS_DASHBOARD });
  const db = requireDB(c.env);

  const members = await db.query.teamMembershipTable.findMany({
    where: eq(teamMembershipTable.teamId, teamId),
    with: {
      user: { columns: { id: true, firstName: true, lastName: true, email: true, avatar: true } },
    },
  });

  const roles = await db.query.teamRoleTable.findMany({ where: eq(teamRoleTable.teamId, teamId) });
  const roleMap = new Map(roles.map((r) => [r.id, r.name]));

  return c.json({
    members: members.map((member) => {
      let roleName = "Unknown";
      if (member.isSystemRole) roleName = member.roleId.charAt(0).toUpperCase() + member.roleId.slice(1);
      else roleName = roleMap.get(member.roleId) || "Custom Role";

      const user = Array.isArray(member.user) ? member.user[0] : member.user;
      return {
        id: member.id,
        userId: member.userId,
        roleId: member.roleId,
        roleName,
        isSystemRole: Boolean(member.isSystemRole),
        isActive: Boolean(member.isActive),
        joinedAt: member.joinedAt ? new Date(member.joinedAt) : null,
        user: {
          id: user?.id || "",
          firstName: user?.firstName ?? null,
          lastName: user?.lastName ?? null,
          email: user?.email || "",
          avatar: user?.avatar ?? null,
        },
      };
    }),
  });
});

const updateMemberRoleSchema = z.object({
  roleId: z.string().min(1),
  isSystemRole: z.boolean().optional().default(false),
});

teamsApi.patch("/api/teams/:teamId/members/:userId/role", async (c) => {
  const session = await requireSession(c);
  const teamId = c.req.param("teamId");
  const userId = c.req.param("userId");
  requireTeamPermission({ session, teamId, permission: TEAM_PERMISSIONS.CHANGE_MEMBER_ROLES });
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: `teams:${teamId}:members:change-role`, limit: 100, windowSeconds: 3600 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }

  const body = await c.req.json().catch(() => null);
  const parsed = updateMemberRoleSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);
  const membership = await db.query.teamMembershipTable.findFirst({
    where: and(eq(teamMembershipTable.teamId, teamId), eq(teamMembershipTable.userId, userId)),
  });
  if (!membership) return c.json({ error: "Team membership not found" }, 404);

  await db
    .update(teamMembershipTable)
    .set({ roleId: parsed.data.roleId, isSystemRole: parsed.data.isSystemRole ? 1 : 0, updatedAt: new Date() })
    .where(and(eq(teamMembershipTable.teamId, teamId), eq(teamMembershipTable.userId, userId)));

  await updateAllSessionsOfUser({ env: c.env, userId });
  return c.json({ ok: true });
});

teamsApi.delete("/api/teams/:teamId/members/:userId", async (c) => {
  const session = await requireSession(c);
  const teamId = c.req.param("teamId");
  const userId = c.req.param("userId");
  requireTeamPermission({ session, teamId, permission: TEAM_PERMISSIONS.REMOVE_MEMBERS });
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: `teams:${teamId}:members:remove`, limit: 100, windowSeconds: 3600 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }

  const db = requireDB(c.env);
  const membership = await db.query.teamMembershipTable.findFirst({
    where: and(eq(teamMembershipTable.teamId, teamId), eq(teamMembershipTable.userId, userId)),
  });
  if (!membership) return c.json({ error: "Team membership not found" }, 404);
  if (membership.roleId === SYSTEM_ROLES_ENUM.OWNER && membership.isSystemRole) {
    return c.json({ error: "Cannot remove the team owner" }, 403);
  }

  await db.delete(teamMembershipTable).where(and(eq(teamMembershipTable.teamId, teamId), eq(teamMembershipTable.userId, userId)));
  await updateAllSessionsOfUser({ env: c.env, userId });
  return c.json({ ok: true });
});

teamsApi.get("/api/teams/:teamId/roles", async (c) => {
  const session = await requireSession(c);
  const teamId = c.req.param("teamId");
  requireTeamPermission({ session, teamId, permission: TEAM_PERMISSIONS.ACCESS_DASHBOARD });

  const db = requireDB(c.env);
  const roles = await db.query.teamRoleTable.findMany({
    where: eq(teamRoleTable.teamId, teamId),
  });

  return c.json({
    roles: roles.map((role) => ({
      id: role.id,
      name: role.name,
      description: role.description ?? null,
      permissions: (role.permissions ?? []) as string[],
      isEditable: Boolean(role.isEditable),
      metadata: role.metadata ? JSON.parse(role.metadata) : null,
    })),
  });
});

const createRoleSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().max(1000).optional(),
  permissions: z.array(z.string()).min(1),
  metadata: z.record(z.unknown()).optional(),
});

teamsApi.post("/api/teams/:teamId/roles", async (c) => {
  const session = await requireSession(c);
  const teamId = c.req.param("teamId");
  requireTeamPermission({ session, teamId, permission: TEAM_PERMISSIONS.CREATE_ROLES });
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: `teams:${teamId}:roles:create`, limit: 50, windowSeconds: 3600 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }

  const body = await c.req.json().catch(() => null);
  const parsed = createRoleSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);
  const existing = await db.query.teamRoleTable.findFirst({
    where: and(eq(teamRoleTable.teamId, teamId), eq(teamRoleTable.name, parsed.data.name)),
    columns: { id: true },
  });
  if (existing) return c.json({ error: "A role with this name already exists" }, 409);

  const [role] = await db
    .insert(teamRoleTable)
    .values({
      teamId,
      name: parsed.data.name,
      description: parsed.data.description,
      permissions: parsed.data.permissions,
      metadata: parsed.data.metadata ? JSON.stringify(parsed.data.metadata) : null,
      isEditable: 1,
    })
    .returning();

  if (!role) return c.json({ error: "Could not create role" }, 500);

  return c.json({
    role: {
      id: role.id,
      name: role.name,
      description: role.description ?? null,
      permissions: parsed.data.permissions,
      isEditable: true,
      metadata: parsed.data.metadata ?? null,
    },
  });
});

const updateRoleSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().max(1000).optional(),
  permissions: z.array(z.string()).min(1).optional(),
  metadata: z.record(z.unknown()).optional(),
});

teamsApi.patch("/api/teams/:teamId/roles/:roleId", async (c) => {
  const session = await requireSession(c);
  const teamId = c.req.param("teamId");
  const roleId = c.req.param("roleId");
  requireTeamPermission({ session, teamId, permission: TEAM_PERMISSIONS.EDIT_ROLES });
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: `teams:${teamId}:roles:edit`, limit: 100, windowSeconds: 3600 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }

  const body = await c.req.json().catch(() => null);
  const parsed = updateRoleSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Invalid input" }, 400);

  const db = requireDB(c.env);
  const role = await db.query.teamRoleTable.findFirst({
    where: and(eq(teamRoleTable.id, roleId), eq(teamRoleTable.teamId, teamId)),
  });
  if (!role) return c.json({ error: "Role not found" }, 404);
  if (!role.isEditable) return c.json({ error: "This role cannot be edited" }, 403);

  if (parsed.data.name && parsed.data.name !== role.name) {
    const conflict = await db.query.teamRoleTable.findFirst({
      where: and(eq(teamRoleTable.teamId, teamId), eq(teamRoleTable.name, parsed.data.name)),
      columns: { id: true },
    });
    if (conflict && conflict.id !== roleId) return c.json({ error: "A role with this name already exists" }, 409);
  }

  await db
    .update(teamRoleTable)
    .set({
      ...(parsed.data.name ? { name: parsed.data.name } : {}),
      ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
      ...(parsed.data.permissions ? { permissions: parsed.data.permissions } : {}),
      ...(parsed.data.metadata !== undefined ? { metadata: parsed.data.metadata ? JSON.stringify(parsed.data.metadata) : null } : {}),
      updatedAt: new Date(),
    })
    .where(eq(teamRoleTable.id, roleId));

  const membersWithRole = await db.query.teamMembershipTable.findMany({
    where: and(eq(teamMembershipTable.teamId, teamId), eq(teamMembershipTable.roleId, roleId), eq(teamMembershipTable.isSystemRole, 0)),
    columns: { userId: true },
  });
  for (const member of membersWithRole) {
    await updateAllSessionsOfUser({ env: c.env, userId: member.userId });
  }

  return c.json({ ok: true });
});

teamsApi.delete("/api/teams/:teamId/roles/:roleId", async (c) => {
  const session = await requireSession(c);
  const teamId = c.req.param("teamId");
  const roleId = c.req.param("roleId");
  requireTeamPermission({ session, teamId, permission: TEAM_PERMISSIONS.DELETE_ROLES });
  const rl = await checkRateLimit({ env: c.env, request: c.req.raw, key: `teams:${teamId}:roles:delete`, limit: 50, windowSeconds: 3600 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(rl.retryAfterSeconds) },
    });
  }

  const db = requireDB(c.env);
  const role = await db.query.teamRoleTable.findFirst({
    where: and(eq(teamRoleTable.id, roleId), eq(teamRoleTable.teamId, teamId)),
  });
  if (!role) return c.json({ error: "Role not found" }, 404);
  if (!role.isEditable) return c.json({ error: "This role cannot be deleted" }, 403);

  const membersWithRole = await db.query.teamMembershipTable.findMany({
    where: and(eq(teamMembershipTable.teamId, teamId), eq(teamMembershipTable.roleId, roleId), eq(teamMembershipTable.isSystemRole, 0)),
    columns: { userId: true },
  });

  await db.delete(teamRoleTable).where(eq(teamRoleTable.id, roleId));
  for (const member of membersWithRole) {
    await updateAllSessionsOfUser({ env: c.env, userId: member.userId });
  }

  return c.json({ ok: true });
});
