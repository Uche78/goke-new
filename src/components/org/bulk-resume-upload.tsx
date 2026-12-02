"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, FileText, Loader2, Upload, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { uploadOrgClientResume } from "@/app/actions/clients";
import { cn } from "@/lib/utils";

export interface ResumeTarget {
  id: string;
  name: string;
  email: string | null;
  hasResume: boolean;
}

const ACCEPTED = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);
const MAX_BYTES = 5 * 1024 * 1024;

type Status = "ready" | "uploading" | "done" | "failed";
interface Item {
  key: string;
  file: File;
  clientId: string;
  /** Problem with the file itself; it can't be uploaded */
  fileError: string | null;
  status: Status;
  error?: string;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9@.]+/g, " ")
    .trim();

/** Finds the client a file name refers to: their email, or their name in either order. */
function matchClient(fileName: string, clients: ResumeTarget[]): string {
  const base = fileName.replace(/\.[^.]+$/, "");
  const lower = base.toLowerCase();
  const byEmail = clients.find((c) => c.email && lower.includes(c.email.toLowerCase()));
  if (byEmail) return byEmail.id;

  const words = ` ${norm(base).replace(/[@.]/g, " ")} `;
  const candidates = clients.filter((c) => {
    const parts = norm(c.name).split(" ").filter(Boolean);
    if (parts.length < 2) return false;
    return parts.every((p) => words.includes(` ${p} `));
  });
  return candidates.length === 1 ? candidates[0].id : "";
}

export function BulkResumeUpload({ clients }: { clients: ResumeTarget[] }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const byId = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  const addFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const next: Item[] = Array.from(files).map((file, i) => ({
      key: `${file.name}-${file.size}-${Date.now()}-${i}`,
      file,
      clientId: matchClient(file.name, clients),
      fileError: !ACCEPTED.has(file.type)
        ? "Not a PDF or DOCX"
        : file.size > MAX_BYTES
          ? "Over 5 MB"
          : null,
      status: "ready",
    }));
    setItems((prev) => [...prev.filter((p) => p.status !== "done"), ...next]);
  };

  const setClient = (key: string, clientId: string) =>
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, clientId } : it)));

  const assignedTwice = useMemo(() => {
    const counts = new Map<string, number>();
    for (const it of items) if (it.clientId && it.status !== "done") counts.set(it.clientId, (counts.get(it.clientId) ?? 0) + 1);
    return new Set(Array.from(counts.entries()).filter(([, n]) => n > 1).map(([id]) => id));
  }, [items]);

  const uploadable = items.filter((it) => it.status !== "done" && !it.fileError && it.clientId && !assignedTwice.has(it.clientId));

  const uploadAll = async () => {
    setRunning(true);
    let ok = 0;
    for (const it of uploadable) {
      setItems((prev) => prev.map((p) => (p.key === it.key ? { ...p, status: "uploading", error: undefined } : p)));
      const fd = new FormData();
      fd.set("resume", it.file);
      let result: Awaited<ReturnType<typeof uploadOrgClientResume>>;
      try {
        result = await uploadOrgClientResume(it.clientId, fd);
      } catch {
        result = { ok: false, error: "Upload failed. Check your connection." };
      }
      if (result.ok) ok++;
      setItems((prev) =>
        prev.map((p) =>
          p.key === it.key ? { ...p, status: result.ok ? "done" : "failed", error: result.ok ? undefined : result.error } : p
        )
      );
    }
    setRunning(false);
    if (ok) {
      toast.success(`Uploaded ${ok} resume${ok === 1 ? "" : "s"}.`);
      router.refresh();
    }
  };

  return (
    <div className="space-y-6">
      <label
        className={cn(
          "flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-border p-8 text-center text-sm hover:border-accent/50",
          running && "pointer-events-none opacity-60"
        )}
      >
        <Upload size={24} strokeWidth={1.5} className="text-accent" />
        <span className="font-medium">Choose resumes</span>
        <span className="text-muted-foreground">
          PDF or DOCX, up to 5 MB each. Name each file with the client&apos;s email or full name, e.g.{" "}
          <code className="text-xs">amina@example.com.pdf</code> or <code className="text-xs">Amina Yusuf.pdf</code>.
        </span>
        <input
          type="file"
          multiple
          accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="sr-only"
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </label>

      {items.length > 0 && (
        <>
          <Card>
            <CardContent className="divide-y divide-border py-1">
              {items.map((it) => {
                const client = byId.get(it.clientId);
                const duplicate = !!it.clientId && assignedTwice.has(it.clientId) && it.status !== "done";
                return (
                  <div key={it.key} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                    <FileText size={16} className="shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate" title={it.file.name}>
                      {it.file.name}
                    </span>
                    {it.fileError ? (
                      <span className="text-destructive">{it.fileError}</span>
                    ) : (
                      <select
                        value={it.clientId}
                        onChange={(e) => setClient(it.key, e.target.value)}
                        disabled={running || it.status === "done"}
                        className={cn(
                          "h-8 w-56 rounded-lg border bg-transparent px-2 text-sm",
                          !it.clientId || duplicate ? "border-amber-400" : "border-input"
                        )}
                        aria-label={`Client for ${it.file.name}`}
                      >
                        <option value="">Pick a client…</option>
                        {clients.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                            {c.email ? ` (${c.email})` : ""}
                          </option>
                        ))}
                      </select>
                    )}
                    <span className="w-40 text-xs">
                      {it.status === "uploading" && (
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <Loader2 size={12} className="animate-spin" /> Uploading…
                        </span>
                      )}
                      {it.status === "done" && (
                        <span className="flex items-center gap-1 text-green-700">
                          <CheckCircle2 size={12} /> Uploaded
                        </span>
                      )}
                      {it.status === "failed" && (
                        <span className="flex items-center gap-1 text-destructive" title={it.error}>
                          <XCircle size={12} /> {it.error ?? "Failed"}
                        </span>
                      )}
                      {it.status === "ready" && !it.fileError && (
                        <span className="text-muted-foreground">
                          {duplicate
                            ? "Two files for one client"
                            : !it.clientId
                              ? "No match"
                              : client?.hasResume
                                ? "Replaces current resume"
                                : "Ready"}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={uploadAll} disabled={running || uploadable.length === 0}>
              {running && <Loader2 size={14} className="mr-1.5 animate-spin" />}
              Upload {uploadable.length} resume{uploadable.length === 1 ? "" : "s"}
            </Button>
            <Button variant="ghost" onClick={() => setItems([])} disabled={running}>
              Clear
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
