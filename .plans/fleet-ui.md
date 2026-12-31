# Fleet in the T3 UI: role starters and lead groups

status: approved 2026-12-27 (mockups: option A sidebar, role starters from New thread)

## Request

1. In the sidebar, a project manager (PM) thread is an accordion: its row is the group heading, and its feature managers (FMs) sit indented under it with what they're building and their PR. The PM row shows the project title, the repo and plan progress.
2. **New thread** can start a PM, an FM or an investigation, with a few fields above the composer, instead of a hand-written brief.

## Design

Nothing here is fleet-specific inside T3. Three generic pieces:

### 1. Thread label and group lead (data)

- `ThreadLabel = { badge?: string ≤ 12, text?: string ≤ 80 }`, single line each. On the app thread, shell, shell patch and `EnvironmentThreadShell` as `label?: ThreadLabel | null`. Set with a new command `thread.label.set { threadId, label: ThreadLabel | null }`.
- `groupLead?: boolean` on the same records. Set with the existing `thread.group.set`, which gains an optional `lead`. Leaving a group clears it. When several members claim it, the first in list order leads.
- Both are organization, not activity: they emit `thread.tags-updated` (older clients decode it and ignore the new keys), never move a thread in Active, and work only while Thread groups is on (the label works always).
- A thread that starts another thread and has no group becomes the **lead** of the new group (`spawnGroup.groupInBatch`). A user grouping threads by hand makes no lead.
- Environment capability `threadLabels: true` so clients know the server keeps both fields.
- MCP: `t3_thread_update` gains `action: "set_label"` with `label: { badge?, text? } | null`. `t3_thread_group` gains `lead?: boolean`.

### 2. Sidebar: the lead is the heading (option A)

- `packages/client-runtime`: `threadGroupLead(members)` picks the lead. Group layout returns the lead key on the heading and leaves the lead out of the member rows.
- Heading with a lead: chevron folds (as today); the rest of the heading opens the lead thread and shows its title, `badge` chip, `label.text`, status (its own, or the members' most urgent when folded) and the PR count. Selected state follows the lead thread.
- Heading without a lead: unchanged.
- Member rows: `badge` chip before the title, `label.text` after it where outline rows have room; the PR indicator they already show stays.
- Web/desktop, `apps/mobile`, `apps/mobile-nitro`.

### 3. Role starters from skills

- A skill may ship `t3-starter.json` next to its `SKILL.md`. The server reads it for every listed skill that has a file (any provider) when it builds a workspace snapshot, validates it, and adds it as `starter` on `ServerProviderSkill`. A bad file is skipped with a log line; the skill still lists.
- Starter schema (v1):
  - `label`, `description`, `badge` (used for the thread's label and the menu chip);
  - `workspace`: `"project"` (project folder) or `"worktree"` (new worktree from the draft's base branch);
  - `title`: template for the thread title (default: first line of the request);
  - `group`: `"lead"` (start a new group with this thread as lead) or `"none"`;
  - `fields[]`: `{ id, label, type: "text" | "choice" | "thread", required?, placeholder?, options?, default?, threadBadge?, sameProject?, emptyLabel?, hidden? }`. A `thread` field picks a thread whose label badge matches (e.g. `PM`, `dispatcher`); `hidden` picks the first match silently;
  - `routeVia`: optional `thread` field id. When that field has a thread, the rendered message goes to that thread instead of starting a new one (an FM "under" a PM goes through the PM);
  - `message`: template with `{{field}}`, `{{request}}` (composer text), `{{project}}`, `{{projectPath}}`, `{{baseBranch}}`, `{{threadId:field}}`.
- `packages/client-runtime/src/threadStarters.ts`: list starters for a project (deduped by skill name across providers), validate fields, render (values are escaped like webhook prompts), and plan the launch (`envMode`, title, group, label) or the routed message.
- New thread: the sidebar button becomes a split button with a menu (Thread, each starter, Open dispatcher if a thread has badge `dispatcher`); the command palette lists the same. A starter opens a normal draft with a role header and its fields above the composer. Send launches with a fixed title (no title generation), sets the label, and the lead group, or sends to the routed thread.
- Web/desktop, `apps/mobile`, `apps/mobile-nitro`.

### 4. Fleet skills

- `skills/fleet-project-manager/t3-starter.json`, `skills/fleet-feature-manager/t3-starter.json`, `skills/fleet-investigate/t3-starter.json`.
- Skills set their labels: dispatcher `badge: "dispatcher"`; PM `badge: "PM"`, title = project title, `text: "<repo> · <n> of <m> merged"` updated with the plan; FM `badge: "fm-<n>"`, title = current feature, `text` = item id. The dispatcher groups each PM as lead (`t3_thread_group` with `lead: true`).

## Out of scope

Dispatcher as an accordion over projects; a user-facing "make lead" menu item (agents and starters set it; ungrouping clears it); translations of skill-provided starter text (skills are English).

## Change log

- 2026-12-27: written from the sidebar and New thread mockups.
