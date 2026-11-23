import "server-only";
import { z } from "zod";
import { AppError, badRequest } from "@/server/errors";
import { getCurrentUserId } from "@/server/services/user";
import type { ApiErrorBody } from "@/lib/contracts";

function errorResponse(err: unknown): Response {
  if (err instanceof AppError) {
    const body: ApiErrorBody = {
      error: { code: err.code, message: err.message, details: err.details },
    };
    return Response.json(body, { status: err.status });
  }
  console.error("[api] unhandled error", err);
  const body: ApiErrorBody = { error: { code: "INTERNAL", message: "Something went wrong" } };
  return Response.json(body, { status: 500 });
}

/**
 * Wraps a route handler: resolves the current user and maps thrown errors to a
 * consistent JSON error shape.
 */
export function handler<Ctx>(
  fn: (args: { req: Request; ctx: Ctx; userId: string }) => Promise<Response>,
): (req: Request, ctx: Ctx) => Promise<Response> {
  return async (req, ctx) => {
    try {
      const userId = await getCurrentUserId();
      return await fn({ req, ctx, userId });
    } catch (err) {
      return errorResponse(err);
    }
  };
}

export async function parseJson<S extends z.ZodType>(req: Request, schema: S): Promise<z.output<S>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw badRequest(result.error.issues[0]?.message ?? "Invalid request", z.flattenError(result.error));
  }
  return result.data;
}

export function parseParam<S extends z.ZodType>(value: string, schema: S, what: string): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw badRequest(`Invalid ${what}`);
  return result.data;
}

/** Reads a binary request body, enforcing a size limit before and after reading. */
export async function readBinary(req: Request, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new AppError(413, "PAYLOAD_TOO_LARGE", "File is too large");
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw new AppError(413, "PAYLOAD_TOO_LARGE", "File is too large");
  if (bytes.byteLength === 0) throw badRequest("Empty body");
  return bytes;
}

export const json = (data: unknown, status = 200) => Response.json(data, { status });
export const noContent = () => new Response(null, { status: 204 });
