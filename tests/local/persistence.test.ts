import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { SketchAILocalDB } from "@/local/db";
import {
  createLocalSnapshot,
  getLocalDrawing,
  getPendingSyncs,
  getPreference,
  listLocalSnapshots,
  markDrawingSynced,
  queueOfflineSync,
  saveLocalDrawing,
  setPreference,
} from "@/local/persistence";

const databases: SketchAILocalDB[] = [];

function createTestDb() {
  const db = new SketchAILocalDB(`test_sketchai_${Math.random().toString(36).slice(2)}`);
  databases.push(db);
  return db;
}

afterEach(async () => {
  await Promise.all(databases.splice(0).map((d) => d.delete()));
});

describe("local-first Dexie persistence", () => {
  it("saves and retrieves a private drawing", async () => {
    const db = createTestDb();
    await saveLocalDrawing(
      {
        id: "d1",
        title: "Architecture",
        folderId: null,
        visibility: "PRIVATE",
        sceneData: { elements: [{ id: "e1", type: "rectangle" }], appState: {} },
        version: 1,
        dirty: true,
      },
      db,
    );

    const loaded = await getLocalDrawing("d1", db);
    expect(loaded).toBeDefined();
    expect(loaded?.title).toBe("Architecture");
    expect(loaded?.dirty).toBe(true);
    expect(loaded?.sceneData.elements).toHaveLength(1);
  });

  it("queues offline sync and clears it when marked synced", async () => {
    const db = createTestDb();
    await saveLocalDrawing(
      {
        id: "d2",
        title: "Offline Sketch",
        folderId: "f1",
        visibility: "PRIVATE",
        sceneData: { elements: [], appState: {} },
        version: 1,
        dirty: true,
      },
      db,
    );
    await queueOfflineSync("d2", 1, { elements: [{ id: "n1", type: "ellipse" }], appState: {} }, db);

    expect(await getPendingSyncs(db)).toHaveLength(1);

    await markDrawingSynced("d2", 2, undefined, db);
    expect(await getPendingSyncs(db)).toHaveLength(0);
    const updated = await getLocalDrawing("d2", db);
    expect(updated?.dirty).toBe(false);
    expect(updated?.version).toBe(2);
  });

  it("caps local snapshots at 20 per drawing", async () => {
    const db = createTestDb();
    for (let i = 0; i < 23; i++) {
      await createLocalSnapshot(
        "d3",
        { elements: [], appState: { step: i } },
        `Snap ${i}`,
        db,
      );
    }
    const snaps = await listLocalSnapshots("d3", db);
    expect(snaps).toHaveLength(20);
  });

  it("stores and reads non-secret preferences", async () => {
    const db = createTestDb();
    expect(await getPreference("minimapOpen", false, db)).toBe(false);
    await setPreference("minimapOpen", true, db);
    expect(await getPreference("minimapOpen", false, db)).toBe(true);
  });
});
