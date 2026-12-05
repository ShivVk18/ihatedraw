/**
 * Signed uploads (C's contract): POST /api/uploads → PUT to the signed URL →
 * POST /api/uploads/:assetId/complete. The only upload path.
 */
import type { UploadCompleteDTO, UploadPurpose, UploadTicketDTO } from "@sketchdoc/core/contracts";

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`Upload failed (${res.status})`);
  return (await res.json()) as T;
}

/** Runs the signed flow and returns the `complete` response (asset URL plus the updated DTO for thumbnails and covers). */
export async function signedUpload<T = UploadCompleteDTO>(
  blob: Blob,
  target: { purpose: UploadPurpose; drawingId?: string; folderId?: string; fileId?: string },
): Promise<T> {
  const ticket = await json<UploadTicketDTO>(
    await fetch("/api/uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...target, mime: blob.type || "application/octet-stream", bytes: blob.size }),
    }),
  );
  const put = await fetch(ticket.url, { method: ticket.method, headers: ticket.headers, body: blob });
  if (!put.ok) throw new Error(`Upload failed (${put.status})`);
  return json<T>(await fetch(`/api/uploads/${encodeURIComponent(ticket.assetId)}/complete`, { method: "POST" }));
}
