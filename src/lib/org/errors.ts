export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string };

const DB_ERROR_MESSAGES: Record<string, string> = {
  seat_limit_reached: "All admin seats are in use. Remove an admin or ask Goke to raise the seat limit.",
  member_has_clients: "This admin still has clients assigned, including archived ones. Reassign them from the Clients page first.",
  client_limit_reached: "This admin already has the maximum number of active clients.",
  assigned_admin_not_member: "That person isn't an admin of this organization.",
  invalid_credit_adjustment: "That adjustment would make the credit balance negative.",
};

/** Turns a Postgres error raised by our triggers/functions into a readable message. */
export function friendlyDbError(error: { message?: string; code?: string } | null | undefined, fallback: string) {
  if (!error?.message) return fallback;
  for (const [key, message] of Object.entries(DB_ERROR_MESSAGES)) {
    if (error.message.includes(key)) return message;
  }
  if (error.code === "23505") return "That already exists.";
  console.error(fallback, error);
  return fallback;
}
