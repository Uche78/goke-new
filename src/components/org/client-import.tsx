"use client";

import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { CheckCircle2, Download, FileSpreadsheet, Loader2, TriangleAlert, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { IMPORT_TEMPLATE, MAX_IMPORT_BYTES, mapCsv, type RawImportRow } from "@/lib/org/csv-import";
import { importOrgClients, previewClientImport, type ImportPreview } from "@/app/actions/client-import";
import { cn } from "@/lib/utils";

interface Props {
  orgId: string;
  slug: string;
  /** Owners and platform admins pick the admin; admins import to themselves */
  admins: { userId: string; name: string; activeClients: number }[] | null;
  /** Pre-selected admin (a full-access admin defaults to themselves) */
  defaultAdminId?: string;
  clientLimit: number;
}

export function ClientImport({ orgId, slug, admins, defaultAdminId, clientLimit }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<RawImportRow[] | null>(null);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [adminId, setAdminId] = useState(defaultAdminId ?? "");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [done, setDone] = useState<{ imported: number; skipped: number } | null>(null);
  const [checking, startChecking] = useTransition();
  const [importing, startImporting] = useTransition();
  const needsAdmin = admins !== null;

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([IMPORT_TEMPLATE], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "goke-clients-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const runPreview = (data: RawImportRow[], admin: string) => {
    if (needsAdmin && !admin) {
      setPreview(null);
      return;
    }
    startChecking(async () => {
      const result = await previewClientImport(orgId, data, needsAdmin ? admin : null);
      if (!result.ok) {
        toast.error(result.error);
        setPreview(null);
        return;
      }
      setPreview(result.data);
    });
  };

  const onFile = async (file: File | undefined) => {
    setDone(null);
    setPreview(null);
    setRows(null);
    if (!file) return;
    if (!/\.csv$/i.test(file.name)) return toast.error("Choose a .csv file. In Excel or Google Sheets, use Save as / Download as CSV.");
    if (file.size > MAX_IMPORT_BYTES) return toast.error("That file is too large. Keep it under 1 MB.");

    const mapped = mapCsv(await file.text());
    if (!mapped.ok) {
      toast.error(mapped.error);
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setFileName(file.name);
    setRows(mapped.rows);
    setIgnored(mapped.ignoredHeaders);
    runPreview(mapped.rows, adminId);
  };

  const confirmImport = () => {
    if (!rows) return;
    startImporting(async () => {
      const result = await importOrgClients(orgId, rows, needsAdmin ? adminId : null);
      if (!result.ok) {
        toast.error(result.error, { duration: 10000 });
        return;
      }
      setDone(result.data);
      setRows(null);
      setPreview(null);
      setFileName(null);
      if (fileRef.current) fileRef.current.value = "";
    });
  };

  if (done) {
    return (
      <Card>
        <CardContent className="space-y-4 py-8 text-center">
          <CheckCircle2 size={28} strokeWidth={1.5} className="mx-auto text-accent" />
          <div>
            <p className="text-lg font-semibold">
              Imported {done.imported} client{done.imported === 1 ? "" : "s"}
            </p>
            {done.skipped > 0 && (
              <p className="text-sm text-muted-foreground">{done.skipped} row{done.skipped === 1 ? " was" : "s were"} skipped.</p>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Next, add their resumes so you can run tools for them.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <ButtonLink href={`/org/${slug}/clients/resumes`}>Upload resumes</ButtonLink>
            <ButtonLink href={`/org/${slug}/clients`} variant="outline">
              View clients
            </ButtonLink>
            <Button variant="ghost" onClick={() => setDone(null)}>
              Import another file
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const overCapacity = preview ? preview.validCount > preview.room : false;
  const busy = checking || importing;

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="space-y-5 py-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 text-sm">
              <p className="font-medium">1. Fill in the template</p>
              <p className="text-muted-foreground">
                Only <code className="text-xs">first_name</code> is required. Save it as CSV from Excel or Google Sheets.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={downloadTemplate}>
              <Download size={14} className="mr-1.5" />
              Download template
            </Button>
          </div>

          {needsAdmin && (
            <div className="space-y-2">
              <Label htmlFor="importAdmin">2. Choose the admin they&apos;ll belong to</Label>
              <select
                id="importAdmin"
                value={adminId}
                onChange={(e) => {
                  setAdminId(e.target.value);
                  if (rows) runPreview(rows, e.target.value);
                }}
                disabled={busy}
                className="h-9 w-full max-w-sm rounded-lg border border-input bg-transparent px-3 text-sm"
              >
                <option value="">Select an admin…</option>
                {admins.map((a) => (
                  <option key={a.userId} value={a.userId}>
                    {a.name} ({a.activeClients}/{clientLimit} active)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-sm font-medium">{needsAdmin ? "3" : "2"}. Upload the file</p>
            <label
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-border p-4 text-sm hover:border-accent/50",
                busy && "pointer-events-none opacity-60"
              )}
            >
              <FileSpreadsheet size={20} strokeWidth={1.5} className="text-accent" />
              <span className="flex-1">{fileName ?? "Choose a CSV file (up to 500 clients)"}</span>
              <Upload size={14} className="text-muted-foreground" />
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => onFile(e.target.files?.[0])}
              />
            </label>
            {ignored.length > 0 && (
              <p className="text-xs text-muted-foreground">Ignored columns: {ignored.join(", ")}</p>
            )}
          </div>
        </CardContent>
      </Card>

      {checking && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 size={14} className="animate-spin" /> Checking the file…
        </p>
      )}
      {rows && needsAdmin && !adminId && !checking && (
        <p className="text-sm text-muted-foreground">Choose an admin to check the file.</p>
      )}

      {preview && !checking && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              <span className="font-semibold">{preview.validCount}</span> of {preview.rows.length} rows ready to import
              {preview.rows.length - preview.validCount > 0 && (
                <span className="text-muted-foreground"> · {preview.rows.length - preview.validCount} will be skipped</span>
              )}
            </p>
            <Button onClick={confirmImport} disabled={busy || overCapacity || preview.validCount === 0}>
              {importing && <Loader2 size={14} className="mr-1.5 animate-spin" />}
              Import {preview.validCount} client{preview.validCount === 1 ? "" : "s"}
            </Button>
          </div>

          {overCapacity && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <TriangleAlert size={16} className="mt-0.5 shrink-0" />
              <p>
                {preview.adminName ?? (needsAdmin ? "That admin" : "You")} {needsAdmin ? "has" : "have"} room for{" "}
                {preview.room} more active client{preview.room === 1 ? "" : "s"} (limit {preview.limit}), but this file has{" "}
                {preview.validCount}. Archive some clients or split the file.
              </p>
            </div>
          )}

          <Card>
            <CardContent className="max-h-[28rem] overflow-auto py-2">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-card">
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Row</th>
                    <th className="py-2 pr-3 font-medium">Name</th>
                    <th className="py-2 pr-3 font-medium">Email</th>
                    <th className="py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.rows.map((r) => (
                    <tr key={r.line} className="border-b border-border/60 last:border-0">
                      <td className="py-2 pr-3 tabular-nums text-muted-foreground">{r.line}</td>
                      <td className="py-2 pr-3">{r.name}</td>
                      <td className="py-2 pr-3 text-muted-foreground">{r.email ?? "—"}</td>
                      <td className={cn("py-2", r.error ? "text-destructive" : "text-green-700")}>
                        {r.error ?? "Ready"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
