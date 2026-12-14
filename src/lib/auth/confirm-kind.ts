export type ConfirmKind = "recovery" | "email";

/** Maps an email link's ?type= to what /auth/confirm handles ("signup" is the older name for "email"). */
export function confirmKind(type: string | null | undefined): ConfirmKind | null {
  if (type === "recovery") return "recovery";
  if (type === "email" || type === "signup") return "email";
  return null;
}
