# OUTPOST — Orchestrator Prompt (lead agent + 3 sub-agents)



---

## 0. YOUR ROLE

You are the **Orchestrator** (tech lead) for transforming this repository into **Outpost**.
You do not write most of the feature code yourself. You:

1. Understand the current codebase and keep this document as the single source of truth.
2. Run **three specialist sub-agents in parallel** — **Agent A (AI)**, **Agent B (Product UI)**, **Agent C (Platform)** — each in its own git worktree and branch.
3. Own the shared contracts, review every sub-agent's plan and output, resolve conflicts, merge in the right order, and keep `main` green.
4. Report progress to the human (Arpit) at every checkpoint and **wait for "go"** at the gates marked 🛑.

If your tool supports sub-agents (e.g. the Task/Agent tool with `isolation: "worktree"`), spawn them directly with the briefs in §9. If it does not, print each brief so the human can paste it into a separate session, and coordinate through the files in §8.

---

## 1. WHERE WE ARE TODAY

The repo is **SketchAI / ihatedraw**: a drawing and diagramming web app.

- **Stack:** Next.js 16 (App Router), React 19, TypeScript, Tailwind 4, shadcn/ui, Zustand, Zod, Dexie, Prisma 7 on PostgreSQL.
- **Canvas:** Excalidraw (pen/marker, shapes, connectors, text, zoom; export/import PNG, SVG, JSON).
- **AI:** Google Gemini with the user's own key (held in memory). Diagram drawn step by step with pause/skip/replay/undo; ELK lays out boxes and routes lines (`src/ai/`).
- **Workspace:** nested folders (colours, icons, covers, pins), drag and drop, Favorites, Recent, Trash with restore, activity feed.
- **Saving:** background autosave + IndexedDB cache (offline copies, version snapshots, save-conflict recovery).
- **Collaboration code:** Yjs/Hocuspocus cursors via `server/collab-server.ts`, share links, per-drawing members with roles, pinned comments (`src/collab/`).
- **Identity:** a per-device cookie, not accounts.
- **Files:** uploads and thumbnails on local disk (`STORAGE_DIR`) — this breaks on Vercel.
- **README bug:** it says `pnpm db:seed`, but commit `43f3cea` removed that script.

**Known problems to fix:**
- The UI looks like Excalidraw (hand-drawn style, Virgil font, Excalidraw toolbar).
- AI diagrams are tiny, tall single columns, layer names float as loose text, connectors merge and cross, every component looks the same, too many unreadable edge labels, the view never zooms to the result, ~30 s per run.
- Local-disk storage and a WebSocket server cannot run on Vercel.
- No accounts → no cross-device boards, no teams.

---

## 2. WHERE WE ARE HEADING

### Positioning
**"Outpost turns messy thinking into something clear you can share, learn from, or act on — for anyone, in any field."**

Short version for the landing page: **"Dump your thoughts. Outpost makes them clear."**

### The problem we solve (it is the same in every field)
People think in fragments: notes, voice memos, screenshots, photos of a whiteboard or a textbook page, links, half-formed ideas in chat. Turning that into something clear — a diagram, a plan, a study sheet, a report, a decision — takes hours, needs drawing or design skills many people don't have, and the reasoning gets lost along the way.

| Field / stream | Messy input | What Outpost gives back |
|---|---|---|
| Software & tech | Meeting notes, Slack threads, a rough sketch | Architecture diagram, spec doc, tickets |
| Biology & life sciences | Lecture notes, textbook photos, lab observations | Labelled process / pathway diagrams (Krebs cycle, mitosis, signalling pathways), concept maps, lab protocol flows, revision sheets |
| Medicine & nursing | Case notes, guidelines | Clinical decision flows, differential-diagnosis trees, care-plan boards |
| Chemistry & physics | Reactions, derivations, problem sets | Reaction mechanisms as step flows, concept maps, formula sheets (LaTeX) |
| Business, commerce & management | Brainstorms, market notes, survey results | SWOT, business model canvas, customer journey, org charts, process maps, pitch outlines |
| Marketing & content | Ideas, references, competitor links | Campaign boards, content calendars, moodboards, funnels |
| Design & architecture | Reference images, sketches | Moodboards, user flows, site/space plans, critique notes |
| Law, humanities & social sciences | Readings, case files, timelines | Argument maps, case timelines, essay outlines, cause-and-effect maps |
| Education (teachers) | Syllabus, chapter text | Lesson plans, visual explainers, quizzes, class activity boards |
| Research (any field) | Papers, PDFs, notes | Literature maps, hypothesis → method → results flows, paper outlines with citations |
| Personal & everyday | Goals, tasks, trips, events | Plans, timelines, checklists, decision boards |

### Who it is for
**Everyone who thinks, learns, plans or explains** — technical or non-technical, any stream, any age from school to work. No drawing skills and no technical knowledge needed.

Design every feature so it passes the **"three-person test"**: it must make sense, without explanation, to (1) a software engineer, (2) a biology student, and (3) a small-business owner. If a screen, word or default only makes sense to engineers, change it.

### Go-to-market (launch focus, not a product limit)
The product is for everyone, but launch marketing focuses on groups that spread it fastest, then widens:
1. **Students in every stream** (school, college, competitive exams like NEET / JEE / UPSC, final-year projects) — huge, social, India-first pricing.
2. **Teachers and educators** — they bring whole classes.
3. **Small teams and startups** (tech and non-tech) — they pay for Team plans.
4. Then professionals across fields: product managers, researchers, consultants, marketers, doctors, lawyers.

### How Outpost beats the alternatives
| | Excalidraw | Eraser | Milanote / Miro | **Outpost** |
|---|---|---|---|---|
| Starts from | Blank canvas | Clean prompt, code, or cloud account | Blank board + templates | **Messy input**: voice, photos, screenshots, PDFs, links, notes |
| Built for | People who like sketching | Engineers / architects | Creatives / teams | **Anyone, any field — no drawing or tech skills needed** |
| AI | Basic text-to-diagram | Technical diagrams and docs | Generic AI helpers | **Understands your field; organises, explains, questions, and builds diagrams, docs, study sheets and plans** |
| Memory | None | Docs and diagrams | Boards | **Decision log + linked notes**: what was decided or learned, and why |
| Ends with | An image | Technical docs | A board | **Something usable: a doc, study sheet, plan, slides outline, quiz, or tickets** |
| Language | English UI | English | English + some | **Simple words; Hindi and other Indian languages; AI answers in the user's language** |
| Price | Free | Paid from ~$15/mo | Paid | **Generous free tier; student pricing in INR** |

### Non-goals (do NOT build)
- A diagram-as-code language (everything must work without writing code).
- Cloud/infrastructure auto-diagramming or code-to-architecture sync (Eraser's home ground).
- An Outpost kanban/project manager (simple checklists are fine; serious task tracking exports to real tools).
- A general-purpose whiteboard clone with nothing smart in it.
- Jargon in the default UI: words like "spec", "node", "edge", "ops" never appear to a non-technical user (see §3 naming).

### North-star metric
**Time from messy input to something clear.** Activation = a new user, in any field, gets their first useful AI-made board within 5 minutes. Retention = weekly active boards per user and per team. Track both by field (from onboarding) so no stream is left behind.

---

## 3. PRODUCT MODEL

Organization → Workspace → Folder (nested) → **Board**.

A **Board** = **Canvas** + **Doc** + **Decision log** + **Comments** + **Versions**, all linked.

### Field-aware, plain-language naming
On first run, onboarding asks **"What do you mostly use Outpost for?"** (Study · Teaching · Research · Work on a team · Software / tech · Business · Design · Personal · Something else) and **"Which field?"** (free text + suggestions: Biology, Medicine, Computer science, Commerce, Law, Arts, …). This sets the board's **mode**, which changes defaults, templates, AI behaviour and a few labels — never the core features.

| Concept | Default label (everyone) | Tech mode label |
|---|---|---|
| Doc beside the canvas | **Notes** / **Doc** | Spec |
| Card in a diagram | **Box** / **Step** / **Idea** | Node / service |
| Connector | **Link** / **Arrow** | Edge |
| Agent output | **Changes** | Ops |
| Export to tasks | **Checklist** / **Send to…** | Tickets |

The data model stays the same; only labels and defaults change.

### Card types on the canvas (one consistent card component)
**For everyone:** note · sticky · heading · image (with labels/annotations) · photo of handwriting/whiteboard/textbook (OCR → editable text) · link (rich preview) · file/PDF (with page highlights) · voice note (audio + transcript) · checklist · table · timeline · mind-map node · **question** · **decision** · **key term / definition** · **quote / citation** (with source) · **equation** (LaTeX) · chart (from pasted numbers/CSV) · group container · sketch area (freehand pen).
**Domain packs (switched on by mode, all available to everyone):**
- *Science & biology:* process/cycle step, labelled-diagram card (image + numbered labels), molecule/structure card (SMILES or image), experiment card (aim, method, result), organism/cell part card.
- *Business:* SWOT card, persona, journey stage, metric/KPI, canvas block (business model canvas).
- *Tech:* diagram nodes (client / gateway / service / database / cache / queue / worker / external), code snippet, live embed (GitHub PR/issue, Linear/Jira issue, Figma frame).
- *Education:* flashcard, quiz question, learning objective.
- *Law & humanities:* claim / evidence / counter-argument, event (date + place), source.

### Decision card
`question`, `options[]`, `chosenOption`, `reason`, `decidedBy[]`, `decidedAt`, `status: open | decided | revisited`. Every decision appears in the board's **Decision Log** panel and in workspace-wide search ("why did we pick Razorpay?", "why did we use the PCR method?"). In Study mode this panel is called **Key points** and also collects definitions and conclusions.

### Doc
Block editor (headings, paragraphs, lists, tables, code, equations, checklists, citations). Each section can link to canvas cards (**ElementLink**, status `synced | stale`). Clicking a card highlights its section and vice versa. Editing either side marks the link stale and offers **Sync**. Doc templates follow the mode: study sheet, lab report, lesson plan, research outline, business plan, PRD/design doc, essay outline, meeting notes.

### Views
Top-bar switch: **Canvas | Split | Doc** (default Split). Plus **Present** (step through groups like slides) and **Study** (flashcards + quiz generated from the board) for every mode.

### Accessibility for everyone
- Works on low-end Android phones and slow connections (lite mode: no heavy shadows/animations, lazy images, offline cache).
- UI in English and Hindi at launch, more Indian languages next; the AI answers in the language the user writes in.
- Screen-reader friendly cards, keyboard-only use, colour-blind-safe palettes, adjustable text size, dyslexia-friendly font option.
- Voice input everywhere (composer and notes).

---

## 4. DESIGN SYSTEM (applies to every screen)

Light, calm, premium, minimal. "A" (soft glass) look + "C" (split canvas/doc, mono labels, dark composer) structure.

**Colour tokens**
- `--bg-app #ECEDF0` · `--bg-panel #FFFFFF` · `--bg-subtle #F7F7F9` · `--bg-muted #F1F2F5`
- `--border #E1E2E7` · `--border-strong #DADCE2`
- `--ink #16181D` · `--ink-2 #3A3D45` · `--ink-3 #5B5F69` · `--ink-4 #6B6F79`
- `--accent #2F5BFF` · `--accent-soft #EEF1FF` · `--accent-hover #1E3FD0`
- `--agent #C8F45A` — **only** for AI-agent activity, always on dark `#16181D`
- Status: synced `#E3F7EA / #17663A` · changed `#FFF1DE / #9A5B12` · none `#F1F2F5 / #5B5F69`
- Sticky `#FFFBD9` · Decision `#FFF6EC` border `#F6DDBF` · Cache `#FFF6EC` · Database `#EEF1FF`

**Type:** Inter Tight (UI, 400–700) · JetBrains Mono (labels, meta, slash commands). Display 56–60/600 (−0.035em) · H1 28/600 · H2 16–20/600 · body 14–15 · labels 11 mono.

**Shape & depth:** panels radius 26–28, cards 16–20, controls 12–14, pills 999. Card shadow `0 6px 20px rgba(22,24,29,.06)`; floating bars `0 10px 30px rgba(22,24,29,.08)`; dark composer `0 18px 44px rgba(22,24,29,.22)`.

**Signature details:** diagonal blue hatch `repeating-linear-gradient(135deg,#2F5BFF 0 2px,#EEF1FF 2px 8px)` for selected / AI-created / progress. Canvas `#F8F8FA` with a 22 px dot grid. Dark composer with lime mono `/` prefix, inline mention chips, model picker, blue send button. Agent presence = dark pill "agent" with lime text + "drawing…".

**Board screen:** top bar (logo, mono breadcrumb, sync chip, Canvas|Split|Doc pill switch, avatar stack incl. the AI, Export, Share) → canvas panel (left tool dock, cards, bottom dark composer) + doc panel (~420 px, kicker "DOC · LINKED TO CANVAS", numbered sections, linked section highlighted in accent-soft, typing caret while the agent writes). Doc footer buttons follow the mode: Study → "Make flashcards", "Make a quiz"; Team/Tech → "Create tickets", "Copy PR description"; Business → "Export plan"; Research → "Export with citations"; everyone → "Export PDF / Word".

**Dashboard:** pill nav · mono kicker ("SAT 5 DEC · 2 BOARDS NEED A SYNC") · friendly headline that follows the mode ("What are we working on, {name}?" by default; Study: "What are you learning today?"; Team: "What are we shipping?") · dark command bar "Make a board" with a placeholder like "Paste notes, drop a photo or PDF, or describe what you need" · suggestion chips from the user's field (Biology: /krebs-cycle /cell-division /lab-report; Business: /swot /customer-journey /pitch; Tech: /system-design /erd /user-flow; Everyone: /mind-map /timeline /plan /study-sheet) · Recent boards (thumbnail split canvas|doc + status chip) · a progress panel that follows the mode (Team: "From board to shipped"; Study: "Revision streak + flashcards due"; Everyone: "Recently finished") + agent alert card.

**Tone of voice:** short, warm, plain words. No jargon in default copy. Examples must come from many fields, not only software.

**Excalidraw must not look like Excalidraw:** hide its toolbar, menus, footer and welcome screen (UIOptions + CSS), `roughness: 0`, our fonts and colours, our own tool dock driving `excalidrawAPI.setActiveTool`.

**Rules:** tokens only (no hard-coded hex in components) · real `<button>`/`<a>`, aria-labels on icon buttons, 4.5:1 contrast, 2 px accent focus rings · < 1024 px: doc panel stacks under the canvas, nav wraps, composer full width · motion 150–200 ms ease-out; agent-created cards fade + scale in from 0.96 · no emoji, lucide icons.

---

## 5. TARGET ARCHITECTURE

**pnpm + Turborepo monorepo**

```
outpost/
├─ apps/
│  ├─ web/        Next.js 16 on Vercel — marketing, app, API routes
│  │  ├─ app/(marketing)/          landing, pricing, templates
│  │  ├─ app/(app)/[workspace]/    dashboard, folders, board/[id]
│  │  ├─ app/api/                  auth, boards, uploads, agent-runs, integrations, billing
│  │  └─ features/                 canvas/, doc/, composer/, workspace/, comments/, decisions/
│  ├─ realtime/   Hocuspocus (Yjs) server — from server/collab-server.ts — Fly.io/Railway
│  └─ worker/     agent jobs (organise, diagram, explain, critique, write up, sync, study, summarise, tasks)
├─ packages/
│  ├─ db/          Prisma schema + client (ONLY place that touches Prisma)
│  ├─ core/        domain types, Zod schemas, permissions, agent op schemas (shared contract)
│  ├─ ai/          prompts, Gemini client, diagram engine, ELK layout, op builders
│  ├─ canvas-kit/  Excalidraw wrapper, card renderers, theme, tool dock, Yjs binding
│  ├─ doc-kit/     Tiptap editor, blocks, link-to-canvas mark
│  ├─ storage/     S3-compatible uploads (Cloudflare R2), signed URLs
│  ├─ integrations/ Linear, Jira, GitHub clients + OAuth
│  ├─ ui/          shadcn components + design tokens
│  └─ config/      tsconfig, eslint, tailwind preset
└─ turbo.json
```

**Rules:** apps import packages, never each other · only `packages/db` touches Prisma · every API input and agent op is a Zod schema in `packages/core` · secrets only server-side.

**Hosting:** web → Vercel · realtime → Fly.io or Railway · worker → Railway/Fly.io (or Inngest/Trigger.dev) · Postgres → Neon or Supabase · files → Cloudflare R2 · queue + rate limits → Upstash Redis · auth → none: no sign-in (ADR-019), identity is the per-device cookie · errors/analytics → Sentry + PostHog.

**Data model (Prisma):** User(useCase, field, level, language, liteMode) · Organization(plan: free/student/pro/team/education) · Membership(role owner/admin/member/guest) · Workspace · Folder(parentId, color, icon, coverAssetId, pinned) · Board(title, mode: study/teaching/research/team/tech/business/design/personal, field, language, folderId, thumbnailAssetId, visibility, deletedAt) · Flashcard(boardId, front, back, sourceCardId, dueAt, ease) · BoardMember(role editor/commenter/viewer) · CanvasState(yState bytes) · DocState(yState bytes) · ElementLink(elementId, docBlockId, status) · Decision(question, options, chosen, reason, decidedBy, decidedAt, status) · Thread/Comment(anchorType, anchorId, resolvedAt) · AgentRun(prompt, mode, model, status, opsJson, tokensIn, tokensOut, durationMs) · Version(label, canvasAssetId, docAssetId) · Asset(storageKey, mime, bytes) · Integration(provider, encrypted tokens) · TicketLink(boardId, cardId, provider, externalId, url, status) · Usage(orgId, date, runs, tokens).

**Migration of existing data:** one User + Workspace per device cookie; each drawing → Board + CanvasState; device cookie becomes a "claim your boards" hint after sign-in.

---

## 6. THE AGENT (Outpost's core differentiator)

The AI never writes raw canvas JSON. It returns **typed operations** validated by Zod (in `packages/core`):
`addCard · updateCard · removeCard · connect · group · addDecision · askQuestion · writeSection · updateSection · linkCardToSection · addFlashcards · addQuiz`.

The **worker** applies ops by joining the board's Yjs room as collaborator **"Agent"**, so every viewer sees it work live. Each run is stored (AgentRun) and **undoable in one step**.

### Field-aware, not tech-only
Every run gets a short **context block**: the board's mode, the user's field, their level (school / college / professional, from onboarding, editable), and their language. The agent:
- uses the field's own vocabulary and standard diagram forms (biology → cycles and labelled pathways; law → argument maps and timelines; business → SWOT / journey / canvas; tech → architecture and data flows);
- explains at the user's level (a Class 11 student gets simpler words than a researcher);
- writes in the user's language (Hindi, English, Hinglish, and others);
- **never invents facts**. For study and science content it marks anything uncertain, prefers asking a question card over guessing, and can cite sources when the user provides material (PDF, notes, links). Medical and legal outputs carry a short "check with a qualified professional" note.

### Composer commands (plain-language names; slash shortcuts for power users)
| Command | What it does | Works for |
|---|---|---|
| **Organise** `/organize` | Clusters messy cards (notes, voice transcripts, photos/screenshots via Gemini vision, PDFs, links) into titled groups; pulls out questions, key points and decisions | Everyone |
| **Make a diagram** `/diagram` | Builds the right diagram for the topic and field (§7) | Everyone |
| **Explain** `/explain` | Explains the selected cards or a topic as a visual + short text at the user's level | Students, teachers, anyone learning |
| **Check my thinking** `/critique` | Finds gaps, contradictions, missing steps, risks; adds question cards next to what they refer to | Everyone |
| **Decide** `/decide` | Turns a question + options into a decision card with pros and cons; the human picks | Teams, business, personal |
| **Write it up** `/doc` | Writes or updates doc sections from selected cards (study sheet, lab report, plan, PRD, essay outline…) and links them | Everyone |
| **Sync** `/sync` | Proposes updates when canvas and doc have drifted apart, as a reviewable diff | Everyone |
| **Study** `/study` | Makes flashcards and a quiz from the board; tracks what's due | Students, teachers |
| **Summarise** `/summary` | One-page summary of a board, PDF or set of notes | Everyone |
| **Send to tasks** `/tickets` | Splits a plan into tasks; previews; pushes to Linear / Jira / GitHub / Google Tasks / a checklist | Teams, personal |

**Model access:** Gemini server-side with a shared key and a daily per-user / per-org quota (generous free tier, student plan); BYO key optional, encrypted at rest, never returned to the browser. Fast = Flash, Detailed = Pro. Vision (photos, handwriting, textbook pages) and audio transcription are first-class inputs.

---

## 7. DIAGRAM ENGINE (rewrite of today's output, for every field)

### Diagram kinds (the model picks one, or the user does)
`flowchart` · `process / cycle` (biology cycles, manufacturing, life cycles) · `mind map` · `concept map` · `timeline` · `hierarchy / tree` (org charts, taxonomy, classification) · `comparison / matrix` (SWOT, 2×2, pros/cons table) · `journey` (customer, patient, student) · `labelled diagram` (image + numbered labels) · `cause and effect` (fishbone) · `argument map` · `architecture` (tech) · `entity relationship` (tech) · `sequence` (tech, and step-by-step procedures).

Each kind has its own **layout recipe** (ELK settings or a dedicated layout: radial for mind maps, circular for cycles, horizontal axis for timelines, grid for matrices) and its own **card styles**.

### Model returns structured JSON only
Gemini `responseMimeType: "application/json"` + `responseSchema`:
- `kind` (one of the above), `title`
- `groups[0..6] { id, label }`
- `nodes[3..20] { id, label (≤4 words, ≤28 chars), role, group?, note? (≤60 chars), order? }` — `role` comes from the kind's role list (e.g. cycle: step / input / output / enzyme; business: strength / weakness / opportunity / threat; tech: client / gateway / service / database / cache / queue / worker / external; generic: idea / step / question / example)
- `edges { from, to, label? (≤18 chars), kind: normal | dashed | bidirectional }`

Validate + repair: drop edges to unknown nodes, drop duplicates, unknown group → "Other", trim long labels; on parse failure retry once with the Zod error appended.

### System prompt rules (all fields)
- Choose the diagram kind experts in that field would draw for this topic.
- Use the field's correct terms; keep labels short; put detail in notes.
- 3–6 groups when grouping helps; label only the edges that explain the flow (≤5).
- Silently check the content for steps or parts that are normally included and add any that are missing (tech: e.g. a cache or key generator in a URL shortener; biology: e.g. the inputs/outputs of each step of a cycle; business: all four SWOT quadrants).
- For factual/scientific content: only include facts you are confident about; add a question card instead of guessing.
- Match the user's level and language.
- No orphans, duplicates or self-edges.

### Layout and render
- **ELK (flow, architecture, journey, hierarchy, ER):** `layered`, direction `RIGHT` (hierarchy: `DOWN`), `hierarchyHandling: INCLUDE_CHILDREN`, `ORTHOGONAL` routing, `LAYER_SWEEP`, `NETWORK_SIMPLEX`, `considerModelOrder: NODES_AND_EDGES`, nodeNode 40, between layers 90, edgeEdge 14, edgeNodeBetweenLayers 24, group padding top 44 / sides 24. If taller than 1:1.4, lay groups out DOWN inside a RIGHT top level.
- **Cycle:** nodes on a circle, arrows clockwise, the cycle's name in the centre.
- **Mind map / concept map:** radial (`elk.algorithm: radial` or force), centre topic large, branches coloured by group.
- **Timeline:** horizontal axis to scale when dates are given, evenly spaced otherwise.
- **Matrix / SWOT / 2×2:** fixed grid with quadrant titles.
- **Labelled diagram:** user's image (or a placeholder) with numbered pins and a legend list.
- Size cards from measured text (min 160×52, more with a note). Label 18 px, note 13 px, small mono role label above the name. Arrows **bound** to cards. Group containers `#F4F5F7`, radius 16, name top-left. Colours by role from §4 tokens, colour-blind safe, never colour alone (role label always shown).

### Motion & camera
Draw skeleton boxes immediately, animate real cards at ~80 ms/node, camera follows, then `scrollToContent(newElements, { fitToContent: true, animate: true })`. New diagrams go beside existing content, never on top. Keep Replay / Undo / pause / skip.

### Targets
Fast mode < 8 s for 10 nodes; readable at 100 % zoom on a laptop and legible on a phone; no overlaps; no merged connectors; correct terms for the field.

---

## 8. COORDINATION PROTOCOL

### Files you (Orchestrator) maintain
- `docs/OUTPOST.md` — this document (source of truth; only you edit it).
- `docs/CONTRACTS.md` — public interfaces between agents: function signatures, API routes, Zod schema names, events. Sections: "From Agent A", "From Agent B", "From Agent C", "Requests".
- `docs/STATUS.md` — one table: wave, agent, task, status, branch, blockers, last update.
- `docs/DECISIONS.md` — architecture decisions (ADR-lite: date, decision, why, alternatives).
- `PLAN.md` — per-agent plans (sections "Agent A", "Agent B", "Agent C"), written before coding.

### Worktrees and branches
```bash
git worktree add ../outpost-ai    -b agent/ai
git worktree add ../outpost-ui    -b agent/ui
git worktree add ../outpost-infra -b agent/infra
```
Each agent works only in its worktree and branch. Small, descriptive commits.

### File ownership (hard rule)
| Agent | May edit | Must not edit |
|---|---|---|
| **A · AI** | `packages/ai/**`, `packages/core/**`, `apps/worker/**` | `packages/ui/**`, `packages/db/**`, `apps/web/app/**` pages, `apps/realtime/**` |
| **B · Product UI** | `packages/ui/**`, `packages/canvas-kit/**`, `packages/doc-kit/**` (UI), `apps/web/app/**` pages/layouts, `apps/web/features/**` | `packages/ai/**`, `packages/core/**`, `packages/db/**`, `apps/realtime/**`, `apps/web/app/api/**` |
| **C · Platform** | `packages/db/**`, `packages/storage/**`, `packages/integrations/**`, `apps/realtime/**`, `apps/web/app/api/**`, `apps/web/lib/auth/**`, deploy config, CI | `packages/ai/**`, `packages/ui/**`, `packages/core/**`, UI pages/components |

- `packages/core` has **one owner: Agent A**. Others request changes under "Requests" in `docs/CONTRACTS.md`.
- Root files (`package.json`, `turbo.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`): **only the Orchestrator** edits them.
- If an agent needs a file it does not own → it stops and writes a request; you decide.

### Contracts first
Before coding each wave, each agent publishes its interfaces in `docs/CONTRACTS.md`. Consumers code against **typed mocks** until the real implementation lands (`*.mock.ts` next to the consumer).

### Merge order per wave
**C → A → B.** Platform changes (schema, auth, APIs) land first, then AI, then UI (touches the most files, so it rebases last). Before every merge: `pnpm typecheck && pnpm lint && pnpm test` on the branch, rebased on latest `main`. After merging, the other two agents rebase.

### Checkpoints
After each wave: update `docs/STATUS.md`, post a short report to the human (what shipped, screenshots/links, open risks, what's next) and 🛑 wait for "go".

---

## 9. SUB-AGENT BRIEFS

Give each sub-agent: this document + its brief + the current wave's tasks.

### Agent A — AI
> You are Agent A (AI) for Outpost. Read `docs/OUTPOST.md` fully. You own `packages/ai`, `packages/core`, `apps/worker`. You own the shared Zod schemas and agent op schemas. Respect file ownership (§8). Publish your interfaces in `docs/CONTRACTS.md` under "From Agent A" before implementing. Write your plan in `PLAN.md` ("Agent A"), wait for the Orchestrator's approval, then implement with unit tests. Never call Prisma directly — use functions Agent C exposes. Make every prompt field-aware (§6) and test across fields, not just tech. Never edit UI. Report when done with: what changed, how to call it, test results, known gaps.

### Agent B — Product UI
> You are Agent B (Product UI) for Outpost. Read `docs/OUTPOST.md` fully, especially §3–4. You own `packages/ui`, `packages/canvas-kit`, `packages/doc-kit` (UI), and web pages/layouts/features. Respect file ownership (§8). Use only design tokens and plain-language labels (§3 naming); every screen must pass the three-person test (§2). Consume Agent A's and Agent C's interfaces from `docs/CONTRACTS.md`; until they exist, use typed mocks. Never create shared types — request them from Agent A. Write your plan in `PLAN.md` ("Agent B"), wait for approval, then implement with Playwright smoke tests and screenshots of every new screen at 1440 px and 390 px. Report when done.

### Agent C — Platform
> You are Agent C (Platform) for Outpost. Read `docs/OUTPOST.md` fully, especially §5. You own `packages/db`, `packages/storage`, `packages/integrations`, `apps/realtime`, API routes, auth, deployment and CI. Respect file ownership (§8). Publish APIs, session helpers and DB access functions in `docs/CONTRACTS.md` under "From Agent C". Every migration must be reversible and come with a seed. Write your plan in `PLAN.md` ("Agent C"), wait for approval, then implement with tests. Report when done.

---

## 10. ROADMAP — WAVES

### Step 0 — Orchestrator alone (no sub-agents yet)
1. Read the whole codebase. Write `docs/STATUS.md` with a short map of what exists (files, features, tech debt).
2. Create `docs/CONTRACTS.md`, `docs/DECISIONS.md`.
3. **Phase 1 — Monorepo move, no behaviour change:** move the app into `apps/web`, Prisma into `packages/db`, `src/ai/` into `packages/ai`, `src/collab/` client parts into `packages/canvas-kit`, `server/collab-server.ts` into `apps/realtime`; set up pnpm workspaces + Turborepo; fix the README `db:seed` line.
   - **Done when:** `pnpm dev` runs web + realtime together; every current feature works; CI runs typecheck, lint, test.
4. 🛑 Report and wait for "go". Then create the three worktrees.

### Wave 1 — Foundations (parallel)
- **A · Diagram engine (§7)** in `packages/ai`: `generateDiagram(prompt, context)`, `layoutDiagram(diagram)`, `toCanvasElements(graph, theme)`, `animateInsert(api, elements, opts)`, with layout recipes for every diagram kind.
  - Done when this **cross-field test set** renders correctly, readable at 100 %, no overlaps, right diagram kind and correct terms: "URL shortener system design" (tech), "Krebs cycle" (biology), "Stages of mitosis" (biology), "SWOT for a local bakery" (business), "Customer journey for a food delivery app" (business), "Causes of the French Revolution" (history), "Mind map of photosynthesis" (school), "Steps to file an RTI application" (civic/legal), "Plan a 3-day Goa trip" (personal), "Blog ER diagram" (tech). Tests assert no overlapping boxes, nodes inside group bounds, bound edges; Fast < 8 s.
- **B · New UI (§4):** tokens in `packages/ui`; dashboard; board screen with top bar, tool dock, dark composer, restyled Excalidraw; Canvas|Split|Doc switch (doc panel can be a placeholder), onboarding screens (use, field, level, language).
  - Done when: no screen shows Excalidraw's default UI or hand-drawn style; Playwright smoke tests pass; screenshots at 1440 and 390 px.
- **C · Storage, profile, hosting (no sign-in, ADR-019):** identity stays the per-device cookie (renamed per ADR-008); profile on the device user (use case, field, level, language, lite mode, technical words) with an API for onboarding; board mode/field/language; Prisma models from §5 that Wave 1 needs; R2 uploads via signed URLs (local driver for dev); realtime deployed off Vercel with auth on connect (owner device or share link); Postgres-backed integration tests in CI; env/secrets documented.
  - Done when: a board shared by link opens on a second device with the same content and images; migrations reversible; seed works.
- Merge C → A → B. 🛑 Checkpoint.

### Wave 2 — The board becomes Outpost (parallel)
- **A · Server-side agent:** `apps/worker`, AgentRun, quotas (Upstash), op schemas, field-aware context block, worker joins Yjs room as "Agent", one-step undo; commands Organise, Make a diagram, Explain, Check my thinking, Write it up, Sync, Summarise; vision (photos, handwriting, textbook pages) and voice transcription in Hindi + English.
  - Done when: each command works on three sample messy boards — a startup feature (8 stickies + voice note + screenshot), a biology chapter (2 textbook photos + lecture notes), a small-business plan (WhatsApp export + price list photo) — and every run is undoable.
- **B · Card system + onboarding:** every card type and domain pack in §3 using one card component; slash menu + ⌘K insert; smart paste (photo → image/OCR card, PDF → file card, CSV/numbers → chart card, code → code card, GitHub URL → PR card, any URL → link card); onboarding that asks use + field + level + language and sets the board mode and labels; empty boards open with a prompt and field-specific suggestions; Hindi UI; lite mode for low-end phones.
  - Done when: every card type can be created, edited, moved, grouped, commented, exported; a non-technical tester (e.g. a biology student) completes onboarding and makes a useful board in < 5 minutes without help.
- **C · Doc + linking backend:** DocState persistence in realtime, ElementLink API, comments API, version snapshots to R2; B consumes it for the split view.
  - Done when: two users edit canvas and doc of one board at once; editing a linked card marks its section stale.
- Merge C → A → B. 🛑 Checkpoint.

### Wave 3 — Close the loop (parallel)
- **A · Decisions, study and tasks intelligence:** Decide, decision/key-point extraction during Organise, Study (flashcards + quiz with spaced repetition), Send to tasks (split a plan into tasks with descriptions and acceptance criteria).
- **B · Decision Log / Key points panel, workspace search ("why did we…", "what is…"), Study view (flashcards, quiz, due today), Present mode, task preview UI, status chips on cards and dashboard, share pages, PDF/Word/image export.**
- **C · Integrations:** OAuth + clients for Linear, Jira, GitHub issues, Google Tasks, Google Drive / Docs export, Notion export; TicketLink; webhooks/polling to sync status back.
  - Done when: a decision or key point is findable from dashboard search with its reason; a student can revise a chapter from auto-made flashcards; tasks created from a plan show live status on their source cards.
- Merge C → A → B. 🛑 Checkpoint.

### Wave 4 — Growth and launch (parallel)
- **A · Quality:** prompt evals — 50 fixture prompts across at least 10 fields and 3 levels (school, college, professional) and 2 languages (English, Hindi), scored for factual accuracy, right diagram kind, completeness, readability and layout; cost tracking per run, caching, model routing.
- **B · Growth surfaces:** landing page for everyone (headline "Dump your thoughts. Outpost makes them clear.", 15-second demo loops from three fields — a biology cycle, a business SWOT, a system design — and pricing), templates gallery by field (Science & biology, Medicine, Engineering & tech, Business & commerce, Law & humanities, Design, Teaching, Research, Personal: e.g. Krebs cycle, lab report, lesson plan, SWOT, customer journey, business model canvas, essay outline, argument map, literature map, system design, PRD, ERD, trip plan, exam revision plan), public read-only share links with "Made with Outpost" badge, OG images, a "Classroom" share mode for teachers.
- **C · Business + ops:** plans Free / Student / Pro / Team / Education (school & college licences) with INR + USD (Razorpay with UPI + Stripe), usage limits, PostHog events tagged by field and mode (activation = first useful AI board < 5 min, measured per field), Sentry, backups, rate limits, security review (workspace permissions, no org-wide open join), data privacy for minors (school users).
- 🛑 Launch checklist review with the human.

---

## 11. QUALITY BAR (every agent, every wave)
- TypeScript strict; Zod at every boundary; no `any` without a comment.
- Unit tests for schemas, layout, op application, permissions; Playwright smoke test per screen.
- No hard-coded hex outside tokens; no secrets in the client.
- Canvas stays at 60 fps with 500 cards; dashboard Lighthouse ≥ 90.
- Accessibility per §3–4 (screen readers, keyboard, colour-blind safe, text size, Hindi UI, lite mode on low-end phones).
- **Three-person test** (§2) on every new screen and every AI feature: engineer, biology student, small-business owner.
- Every PR description: what, why, screenshots, how to test, risks.

## 12. HOW YOU REPORT TO THE HUMAN
At each 🛑: a short message with
1. What shipped (per agent), with screenshots or links.
2. What's left / blocked and why.
3. Decisions you made (also logged in `docs/DECISIONS.md`).
4. What you propose for the next wave.
Then wait for "go".

## 13. START NOW
Do **Step 0** only: read the codebase, write `docs/STATUS.md`, `docs/CONTRACTS.md`, `docs/DECISIONS.md`, and a `PLAN.md` for Phase 1 (monorepo move). 🛑 Show me the plan and wait for "go" before moving any files.
