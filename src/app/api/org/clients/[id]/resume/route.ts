import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSessionUser } from "@/lib/org/access";
import { getClientAccess, getClientResume } from "@/lib/org/clients";

/** Redirects to a short-lived signed URL for the client's current resume. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ca = await getClientAccess(id, user.id);
    if (!ca) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const resume = await getClientResume(id);
    if (!resume) return NextResponse.json({ error: "No resume on file" }, { status: 404 });

    const { data, error } = await createAdminClient()
      .storage.from("resumes")
      .createSignedUrl(resume.storage_path, 60, { download: resume.file_name });
    if (error || !data) return NextResponse.json({ error: "Could not access resume" }, { status: 500 });

    return NextResponse.redirect(data.signedUrl);
  } catch (e) {
    console.error("client resume download error:", e);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
