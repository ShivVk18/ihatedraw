import { expect, test } from "@playwright/test";
import { apiCreateDrawing, apiCreateFolder, uniq } from "./helpers";

test.describe("workspace explorer", () => {
  test("creates, renames and nests folders from the sidebar", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    // New root folder → starts in inline-rename mode.
    await page.getByRole("button", { name: "New folder at root" }).click();
    const name = uniq("System Design");
    await page.getByRole("textbox", { name: "New name" }).fill(name);
    await page.keyboard.press("Enter");
    const folderRow = page.getByRole("treeitem", { name });
    await expect(folderRow).toBeVisible();

    // Nested folder via the context menu.
    await folderRow.click({ button: "right" });
    await page.getByRole("menuitem", { name: "New folder" }).click();
    const child = uniq("URL Shortener");
    await page.getByRole("textbox", { name: "New name" }).fill(child);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("treeitem", { name: child })).toBeVisible();

    // Rename with F2 and check persistence after reload.
    await page.getByRole("treeitem", { name: child }).focus();
    await page.keyboard.press("F2");
    const renamed = `${child} v2`;
    await page.getByRole("textbox", { name: "New name" }).fill(renamed);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("treeitem", { name: renamed })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("treeitem", { name: renamed })).toBeVisible(); // expansion state persisted
    await page.getByRole("treeitem", { name: renamed }).click();
    await expect(page.getByRole("heading", { name: renamed })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText(name);
  });

  test("moves a drawing between folders by drag and drop", async ({ page, request }) => {
    const a = await apiCreateFolder(request, uniq("Folder A"));
    const b = await apiCreateFolder(request, uniq("Folder B"));
    const d = await apiCreateDrawing(request, uniq("Movable"), a.id);

    await page.goto(`/folders/${a.id}`);
    const card = page.getByRole("link", { name: new RegExp(d.title) }).first();
    await expect(card).toBeVisible();
    await card.dragTo(page.getByRole("treeitem", { name: b.name }));
    await expect(page.getByText(`Moved “${d.title}” to ${b.name}`)).toBeVisible();

    await page.goto(`/folders/${b.id}`);
    await expect(page.getByText(d.title).first()).toBeVisible();
  });

  test("moves a folder with the Move to… dialog and blocks moving into its own child", async ({ page, request }) => {
    const parent = await apiCreateFolder(request, uniq("Parent"));
    const kid = await apiCreateFolder(request, uniq("Kid"), parent.id);
    const target = await apiCreateFolder(request, uniq("Target"));

    await page.goto("/");
    await page.getByRole("treeitem", { name: parent.name }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move to…" }).click();
    const dialog = page.getByRole("dialog");
    // Its own child is not offered as a destination.
    await expect(dialog.getByRole("option", { name: new RegExp(kid.name) })).toHaveCount(0);
    await dialog.getByRole("option", { name: new RegExp(target.name) }).click();
    await expect(page.getByText(`Moved “${parent.name}” to ${target.name}`)).toBeVisible();

    await page.goto(`/folders/${parent.id}`);
    await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText(target.name);
  });

  test("moves a folder tree to the trash with undo, restores it, and deletes it forever", async ({ page, request }) => {
    const root = await apiCreateFolder(request, uniq("Doomed"));
    const sub = await apiCreateFolder(request, uniq("Sub"), root.id);
    await apiCreateDrawing(request, uniq("Inside"), sub.id);

    await page.goto(`/folders/${root.id}`);
    await page.getByRole("treeitem", { name: root.name }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move to trash" }).click();
    await expect(page.getByRole("treeitem", { name: root.name })).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/); // left the trashed folder's page

    // Undo from the toast brings the whole tree back.
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("treeitem", { name: root.name })).toBeVisible();

    // Trash it again (keyboard), then manage it from the Trash page.
    await page.getByRole("treeitem", { name: root.name }).focus();
    await page.keyboard.press("Delete");
    await expect(page.getByRole("treeitem", { name: root.name })).toHaveCount(0);
    let snap = (await (await request.get("/api/workspace")).json()) as { folders: { id: string }[] };
    expect(snap.folders.some((f) => f.id === sub.id)).toBe(false);

    await page.getByRole("link", { name: /^Trash/ }).click();
    await expect(page.getByRole("heading", { name: "Trash" })).toBeVisible();
    await expect(page.getByText(root.name, { exact: true })).toBeVisible();
    await expect(page.getByText(/1 drawing · 1 folder/)).toBeVisible();

    await page.getByRole("button", { name: `Delete “${root.name}” permanently` }).click();
    const alert = page.getByRole("alertdialog");
    await expect(alert).toContainText("1 drawing · 1 folder");
    await alert.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByText(root.name, { exact: true })).toBeVisible();

    await page.getByRole("button", { name: `Delete “${root.name}” permanently` }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete forever" }).click();
    await expect(page.getByText(root.name, { exact: true })).toHaveCount(0);
    const trash = (await (await request.get("/api/trash")).json()) as { folders: { id: string }[] };
    expect(trash.folders.some((f) => f.id === root.id)).toBe(false);
    snap = (await (await request.get("/api/workspace")).json()) as { folders: { id: string }[] };
    expect(snap.folders.some((f) => f.id === root.id)).toBe(false);
  });

  test("drags a drawing onto Trash and restores it from the trash page", async ({ page, request }) => {
    const folder = await apiCreateFolder(request, uniq("Bin test"));
    const d = await apiCreateDrawing(request, uniq("Throwaway"), folder.id);

    await page.goto(`/folders/${folder.id}`);
    const card = page.getByRole("link", { name: new RegExp(d.title) }).first();
    await card.dragTo(page.getByRole("link", { name: /^Trash/ }));
    await expect(page.getByText(`Moved “${d.title}” to trash`)).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(d.title) })).toHaveCount(0);

    await page.goto("/trash");
    await page.getByRole("button", { name: "Restore" }).first().click();
    await expect(page.getByText(`Restored “${d.title}”`)).toBeVisible();
    await page.goto(`/folders/${folder.id}`);
    await expect(page.getByRole("link", { name: new RegExp(d.title) }).first()).toBeVisible();
  });

  test("pins and customizes a folder", async ({ page, request }) => {
    const folder = await apiCreateFolder(request, uniq("Research"));

    await page.goto("/");
    await page.getByRole("treeitem", { name: folder.name }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Pin to Home" }).click();
    const pinned = page.locator("section").filter({ has: page.getByRole("heading", { name: /^Pinned/ }) });
    await expect(pinned.getByRole("link", { name: new RegExp(folder.name) })).toBeVisible();
    await expect.poll(async () => {
      const snap = (await (await request.get("/api/workspace")).json()) as { folders: { id: string; isPinned: boolean }[] };
      return snap.folders.find((f) => f.id === folder.id)?.isPinned;
    }).toBe(true);

    await page.getByRole("treeitem", { name: folder.name }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Customize…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: "teal" }).click();
    await dialog.getByRole("radio", { name: "flask" }).click();
    await expect(dialog.getByRole("radio", { name: "teal" })).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect.poll(async () => {
      const snap = (await (await request.get("/api/workspace")).json()) as { folders: { id: string; color: string; icon: string }[] };
      const f = snap.folders.find((x) => x.id === folder.id);
      return `${f?.color}/${f?.icon}`;
    }).toBe("teal/flask");

    // Description is edited in place on the folder page.
    await page.goto(`/folders/${folder.id}`);
    await page.getByRole("button", { name: "Add a description…" }).click();
    await page.getByRole("textbox", { name: "Description" }).fill("Papers and notes");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Papers and notes" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: "Papers and notes" })).toBeVisible();
  });

  test("quick create, go-to shortcuts, sidebar collapse and folder filter", async ({ page, request }) => {
    const folder = await apiCreateFolder(request, uniq("Shortcuts"));
    const keep = await apiCreateDrawing(request, uniq("Alpha diagram"), folder.id);
    const other = await apiCreateDrawing(request, uniq("Beta notes"), folder.id);

    // Filter within a folder.
    await page.goto(`/folders/${folder.id}`);
    await expect(page.getByRole("link", { name: new RegExp(other.title) }).first()).toBeVisible();
    await page.getByRole("textbox", { name: "Filter this folder" }).fill("alpha");
    await expect(page.getByRole("link", { name: new RegExp(keep.title) }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(other.title) })).toHaveCount(0);

    // G then T goes to the trash; G then H goes home.
    await page.getByRole("heading", { level: 1 }).click();
    await page.keyboard.press("g");
    await page.keyboard.press("t");
    await expect(page).toHaveURL(/\/trash$/);
    await page.keyboard.press("g");
    await page.keyboard.press("h");
    await expect(page).toHaveURL(/\/$/);

    // N opens quick create; typing names the new drawing.
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.keyboard.press("n");
    const title = uniq("Rate limiter");
    await page.keyboard.type(title);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/d\//);
    await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText(title);

    // Sidebar collapses to a rail and remembers it.
    await page.goto("/");
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(page.getByRole("tree")).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await expect(page.getByRole("tree")).toBeVisible();
  });

  test("global search finds drawings and favorites show up", async ({ page, request }) => {
    const folder = await apiCreateFolder(request, uniq("Projects"));
    const d = await apiCreateDrawing(request, uniq("SplitMates Flow"), folder.id);

    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByPlaceholder("Search folders and drawings…").fill(d.title.slice(0, 14));
    await page.getByRole("option", { name: new RegExp(d.title) }).click();
    await expect(page).toHaveURL(new RegExp(`/d/${d.id}$`));

    await page.getByRole("button", { name: "Add to favorites" }).click();
    await expect(page.getByRole("button", { name: "Remove from favorites" })).toBeVisible();
    await page.goto("/favorites");
    await expect(page.getByText(d.title)).toBeVisible();
    await page.goto("/recent");
    await expect(page.getByText(d.title).first()).toBeVisible();
  });
});
