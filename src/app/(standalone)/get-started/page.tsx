import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/org/access";

// Every tool requires an account (GQ-007). /get-started stays as the entry
// point used by marketing CTAs and old links: signed-in users go straight to a
// new analysis; everyone else signs up first and lands there afterwards.
const DESTINATION = "/career-analysis/new";

export default async function GetStartedPage() {
  const user = await getSessionUser();
  if (user) redirect(DESTINATION);
  redirect(`/signup?redirectTo=${encodeURIComponent(DESTINATION)}`);
}
