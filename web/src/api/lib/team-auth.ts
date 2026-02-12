import { HTTPException } from "hono/http-exception";
import type { KVSession } from "./session";

export function requireTeamPermission(params: {
  session: KVSession;
  teamId: string;
  permission: string;
}) {
  const team = params.session.teams?.find((t) => t.id === params.teamId);
  if (!team) throw new HTTPException(403, { message: "Access denied" });
  if (!team.permissions?.includes(params.permission)) throw new HTTPException(403, { message: "Access denied" });
  return team;
}

