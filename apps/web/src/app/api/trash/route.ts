import { handler, json } from "@/server/http";
import { emptyTrash, listTrash } from "@/server/services/trash";

export const GET = handler(async ({ userId }) => json(await listTrash(userId)));

/** Empties the trash permanently. */
export const DELETE = handler(async ({ userId }) => json(await emptyTrash(userId)));
