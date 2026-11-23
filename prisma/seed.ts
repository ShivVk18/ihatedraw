/**
 * Seeds an example workspace (only if the workspace is empty).
 *   pnpm db:seed
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const OWNER = "local-user";

type Tree = { [folder: string]: Tree | string[] };

const EXAMPLE: Tree = {
  "System Design": {
    "URL Shortener": ["Architecture", "Database Design"],
    "Chat Application": ["Message Flow"],
  },
  Projects: {
    "Apna Dhaba": ["Menu Board"],
    SplitMates: ["Settlement Flow"],
  },
  Personal: [],
};

let seq = 0;
const box = (x: number, y: number, w: number, h: number, color: string) => ({
  id: `seed-${++seq}`,
  type: "rectangle",
  x,
  y,
  width: w,
  height: h,
  angle: 0,
  strokeColor: "#1e1e1e",
  backgroundColor: color,
  fillStyle: "solid",
  strokeWidth: 2,
  strokeStyle: "solid",
  roughness: 1,
  opacity: 100,
  groupIds: [],
  frameId: null,
  roundness: { type: 3 },
  seed: seq * 7919,
  version: 1,
  versionNonce: seq * 104729,
  isDeleted: false,
  boundElements: null,
  updated: Date.now(),
  link: null,
  locked: false,
});

const sampleScene = () => ({
  elements: [
    box(0, 0, 180, 90, "#a5d8ff"),
    box(260, 0, 180, 90, "#b2f2bb"),
    box(130, 150, 180, 90, "#ffec99"),
  ],
  appState: { viewBackgroundColor: "#ffffff" },
});

async function createTree(tree: Tree, parentId: string | null) {
  for (const [name, children] of Object.entries(tree)) {
    const folder = await db.folder.create({ data: { name, parentId, ownerId: OWNER } });
    if (Array.isArray(children)) {
      for (const title of children) {
        await db.drawing.create({ data: { title, folderId: folder.id, ownerId: OWNER, sceneData: sampleScene() } });
      }
    } else {
      await createTree(children, folder.id);
    }
  }
}

async function main() {
  await db.user.upsert({ where: { id: OWNER }, create: { id: OWNER, name: "Me" }, update: {} });
  const existing = await db.folder.count({ where: { ownerId: OWNER } });
  if (existing > 0) {
    console.log("Workspace is not empty — skipping seed.");
    return;
  }
  await createTree(EXAMPLE, null);
  console.log("Seeded example workspace.");
}

main()
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => void db.$disconnect());
