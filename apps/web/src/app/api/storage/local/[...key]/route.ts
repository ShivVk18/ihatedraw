import { getBlobStore, localSigningSecret, verifyLocal } from "@sketchdoc/storage";
import { MAX_FILE_BYTES } from "@sketchdoc/core/contracts";

type Ctx = RouteContext<"/api/storage/local/[...key]">;

/**
 * Signed URLs of the fs storage driver (local dev, tests, e2e). With the R2
 * driver this route does not exist (404). The HMAC covers method, key, expiry
 * and, for PUT, the exact content type and length.
 */
const notFound = () => new Response(null, { status: 404 });
const forbidden = () => new Response("Invalid or expired signature", { status: 403 });

async function keyOf(ctx: Ctx): Promise<string> {
  return (await ctx.params).key.join("/");
}

export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  const store = getBlobStore();
  if (store.driver !== "fs") return notFound();
  const url = new URL(req.url);
  const key = await keyOf(ctx);
  const ct = url.searchParams.get("ct") ?? undefined;
  const ok = verifyLocal(
    { method: "GET", key, exp: Number(url.searchParams.get("exp")), contentType: ct },
    url.searchParams.get("sig") ?? "",
    localSigningSecret(),
  );
  if (!ok) return forbidden();
  const bytes = await store.get(key);
  if (!bytes) return notFound();
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": ct ?? "application/octet-stream",
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}

export async function PUT(req: Request, ctx: Ctx): Promise<Response> {
  const store = getBlobStore();
  if (store.driver !== "fs") return notFound();
  const url = new URL(req.url);
  const key = await keyOf(ctx);
  const contentType = (req.headers.get("content-type") ?? "").split(";")[0].trim();
  const len = Number(url.searchParams.get("len"));
  const ok = verifyLocal(
    { method: "PUT", key, exp: Number(url.searchParams.get("exp")), contentType, contentLength: len },
    url.searchParams.get("sig") ?? "",
    localSigningSecret(),
  );
  if (!ok || !(len > 0) || len > MAX_FILE_BYTES) return forbidden();
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.byteLength !== len) return new Response("Body length does not match the signed length", { status: 400 });
  await store.put(key, bytes, { contentType });
  return new Response(null, { status: 200 });
}
