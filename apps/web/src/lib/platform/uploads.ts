/**
 * Signed uploads (C's contract): POST /api/uploads → PUT to the signed URL →
 * POST /api/uploads/:assetId/complete. Behind NEXT_PUBLIC_SIGNED_UPLOADS until
 * C's storage lands; otherwise the caller's proxied PUT is used.
 * TODO(agent/infra merge): make the signed flow the only path.
 */

/** TODO(agent/infra merge): `UploadTicketDTO` / `UploadCompleteDTO` from @outpost/core. */
interface UploadTicketDTO {
  assetId: string;
  url: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresAt: string;
}

export type UploadPurpose = "board-file" | "thumbnail" | "cover";

export const signedUploadsEnabled = () => process.env.NEXT_PUBLIC_SIGNED_UPLOADS === "1";

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`Upload failed (${res.status})`);
  return (await res.json()) as T;
}

/** Runs the signed flow and returns the `complete` response (asset URL plus the updated DTO for thumbnails and covers). */
export async function signedUpload<T = { assetId: string; url: string }>(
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
