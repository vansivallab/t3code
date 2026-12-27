# Dispatcher → Project Manager → Feature Manager on T3 Code

Status: Phase 0 built. Committed to this fork on purpose (with `git add -f`, since `.plans/` is gitignored upstream).

## Goal

Run several features at once with agents that keep working, report on their own, and only interrupt me for real decisions — while I can still open **any** level's chat and talk to it directly, without relaying context through a parent.

Two principles pull against each other and the design has to hold both:

1. **Parallelize the roadmap** across several feature threads.
2. **Reuse feature threads** for as many features as possible, so context built up on one feature (code areas, conventions, my feedback, gotchas) carries into the next instead of being rebuilt from scratch.

The answer: a small pool of long-lived feature managers. When one finishes a feature, the PM picks the next ready feature off the roadmap and gives it to an idle FM (see "Reusing feature managers").

## Platform: T3 Code, not Herdr/Sheprd

Compared component by component on 2026-12-24 (T3 v0.1.17 at `a8c6b102`; Herdr v0.9.5; Sheprd prerelease build v20261224.404).

| Need                                                | T3 Code                                                                                                                                                                             | Herdr + Sheprd                                                                                                                                     |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agents launch, message, read and wait on each other | Built: `t3_thread_launch`, `t3_thread_send`, `t3_thread_read` (structured messages), `t3_thread_wait` (event-driven), fork and merge-back                                           | Herdr reads and types terminal text; Sheprd can start a child chat that wakes its parent, same host only; no documented "message an existing chat" |
| Worktree per thread, branch switching               | Built; the thread follows its worktree's branch                                                                                                                                     | Built                                                                                                                                              |
| Scheduled check-ins, quiet runs, webhook intake     | Built (scheduled tasks, On webhook, quiet runs, hold-while-offline)                                                                                                                 | Sheprd Luau automations with cron and PR triggers; no webhook trigger found; Herdr none                                                            |
| PR/CI wakes the owning agent                        | Built (`watch_pull_request`)                                                                                                                                                        | Built in Sheprd (`chat watch pr`)                                                                                                                  |
| Tickets (Beads, GitHub Issues)                      | Not built; our tracker files                                                                                                                                                        | **Sheprd lists Beads and Issues with atomic claim**, but a person dispatches                                                                       |
| **Mobile**                                          | **Shipping on App Store and Google Play**: open any thread, answer approvals, push, Live Activities, widgets, start threads, thread groups, scheduled tasks (push needs T3 Connect) | Sheprd iOS TestFlight (iOS 26+), Android closed beta, small user base; Herdr none                                                                  |
| Remote and multi-machine                            | T3 Connect, LAN, Tailscale; linked environments                                                                                                                                     | Herdr over SSH; Sheprd relay or Tailscale                                                                                                          |
| Where our code lives                                | Skills only, on existing MCP tools                                                                                                                                                  | Skills plus Luau automations, a webhook bridge, and likely Rust patches to Sheprd                                                                  |
| Estimated effort to Phase 1                         | Skills in 1–2 days, then dogfood                                                                                                                                                    | About 2–3 weeks (estimate)                                                                                                                         |

**Deciding reasons:**

1. Agents get structured thread data and event-driven waits, not scraped terminal text. Compare firstmate's T3 backend with its Herdr backend's terminal heuristics.
2. Mobile is shipping on both app stores today, and every launched thread is openable and pushable from the phone.
3. Scheduled tasks, quiet runs and webhooks already cover the dispatcher's check-ins and alert intake.

**Strongest case for the other side:** Herdr runs about two dozen terminal agents without wrapping them, and Sheprd already has a Beads/Issues board with atomic claims, a richer mobile inbox, and PR automations. It can even display T3 threads. If the center of the design were a ticket board rather than long-lived chat threads, Sheprd would be closer.

**Known T3 gaps:**

- a permission prompt still needs a human; run managers in a mode that doesn't prompt for routine work;
- thread groups are experimental;
- `bd` must be installed for Beads projects.

### Mobile requirement

Everything has to be usable from the phone. On T3 that means:

- **T3 Connect** turned on, for push and for reaching the home machine while away;
- dispatcher, PM and FM threads stay top-level threads, so each one is openable on the phone;
- decisions arrive as a thread waiting for input or as a `needs-you` item the dispatcher reports, so I can answer from the phone;
- `catch-up` pushes to the phone.

Phase 1 is dogfooded partly from the phone, covering both `apps/mobile` and `apps/mobile-nitro`:

- open each level;
- answer a decision;
- approve a merge;
- start a project by messaging the dispatcher.

## Roles

| Role                     | How many                                                                            | Lives in                                                            | Owns                                                                                                                                                                    | Does the coding?                                                              |
| ------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **Dispatcher**           | One per person, across all projects                                                 | One pinned no-project (scratch) thread, fed by an intake thread     | My inbox, watching email/chat/PagerDuty/alerts for new work, deciding what deserves a project, routing new work, nudging stalls, scheduled checks, my standing guidance | No                                                                            |
| **Project manager (PM)** | One per multi-feature project                                                       | A thread in the project, no worktree needed                         | The roadmap: features, order, dependencies, briefs; replanning when things change                                                                                       | No (plans, reviews)                                                           |
| **Feature manager (FM)** | A pool per project, capped (default 3); each FM is reused for feature after feature | A thread in its own worktree, switching to a new branch per feature | Its current feature from brief to merged PR; its FM notes; each feature's status and decision log                                                                       | **Yes** — works in its own thread; uses subagents only for parallel side work |
| Workers                  | Optional                                                                            | Subagents / `delegate_task` children of an FM                       | Side tasks                                                                                                                                                              | Yes                                                                           |

Single-feature work skips the PM: the dispatcher launches an FM directly, or hands the feature to an idle FM in that project.

## How code gets built

**Project manager: request → approved plan → work handed out.**

1. **Review the request.** Restate it, read the code it touches and the repo's guidance, and launch an investigation for any unknown that could change the plan.
2. **Propose an implementation and options.** The plan template (`fleet-project-manager/templates/plan.md`) has these sections: what exists, two or three options with trade-offs, a recommendation, the design, the feature list (dependencies, parallel-safe, done criteria), pool cap, stacking and whether FMs open PRs themselves (`open-pr`).
3. **I iterate on it.** I comment and pick an option; the PM revises until I approve. Nothing launches before approval.
4. **Hand out work.** The approved plan is pushed to the repo as `.plans/<project>.md` on the default branch. Each feature item carries its slice of the design, and the dispatch rule hands features to FMs.
5. **Keep the plan current, then clean it up.** The PM is the only one who edits the plan, using plan-only commits pushed straight to the default branch (after a one-time OK from me; otherwise a PR). FMs re-read it from `origin/<default>`. After each feature merges, the PM checks it off with its PR and records what was built differently or learned. When the project ends, the PM writes an outcome section, then deletes the file. The final version stays in git history.

**Feature manager: brief → merged PR.**

1. **Understand.** Read the plan and the item, and see how the feature fits the goal and its neighbors.
2. **Design.** Write a short design note on the item that keeps things simple and secure (`fleet-feature-manager/references/code-guidelines.md`: repo guidance first, then simplicity rules, the OWASP Top 10:2025 checklist, test and QA-plan rules). A design that departs from the plan goes to the PM, and changes to scope or interfaces go to me.
3. **In parallel:** the FM implements while background subagents (`delegate_task`, shared checkout) write the tests and the QA plan from the design.
4. **Verify.** Run the tests and checks, run the QA plan in the real app against test data, self-review the diff, get a fresh bug review from a review subagent using `fleet-review` (Codex's open-source review rubric), and repeat until it's clean.
5. **Push and open the PR.** Only once tests, checks, every QA step and the review pass; otherwise the FM reports blocked. One PR per feature, ready for review. The brief's `open-pr` says whether the FM opens it itself (`yes`, the default; the brief counts as the explicit ask that repo rules like t3code's "never make a PR unless asked" require) or pushes the branch and waits for my OK (`ask`). The body includes the verification results, then the FM links and watches the PR.

## Reusing feature managers

No upfront grouping of features. The roadmap is a list of features with dependencies. FMs are a reusable pool. Parallelism comes from several FMs working at once; context reuse comes from giving a finished FM its next feature instead of launching a new thread.

### Running features in parallel

Two ready features can run in parallel when:

- neither depends on the other, directly or through another unfinished feature; and
- they don't make heavy, overlapping changes to the same files, schema, or interfaces. When they do, they become sequential, or the PM first writes the shared interface into both briefs.

The PM records this per feature during planning ("parallel-safe with: …") and rechecks it on replan.

**Dispatch rule.** Whenever the set of ready features changes (planning done, a feature completes, a replan), the PM:

1. takes all ready, parallel-safe features in priority order;
2. gives one to each idle FM (best context match first, see below);
3. launches a new FM, each in its own worktree, for each remaining feature, up to the pool cap;
4. leaves the rest ready in the roadmap until an FM frees up.

So one completion can fan out: the FM that finished takes one newly unblocked feature, and the PM launches FMs for the others.

### When a feature completes

1. The FM's PR merges, or is parked waiting only on review. The FM updates its notes and pings the PM: `status=done` or `status=in-review`, plus `ready-for-next`.
2. The PM marks the ticket and recomputes which features are ready (all blockers done).
3. The PM runs the dispatch rule. The FM that just finished gets the ready feature that best matches its context.
4. If nothing is ready, the FM stays idle. It's settled, so it takes no attention, and it's still reusable.

### Which FM gets a ready feature

When more than one FM is idle, prefer the one that just finished a blocker of the feature, or that worked in the same code area. The PM can tell from each FM's notes. Otherwise any idle FM: a warm thread on the same repo still knows the build, tests, conventions and my preferences.

Launch a new FM whenever a parallel-safe feature is ready, no FM is idle, and the pool is below the cap. The cap is how much parallelism I can review, not how much the roadmap allows; with no cap, every parallel-safe ready feature gets a thread at once. A new FM's brief points at the most relevant existing FM's notes, so it doesn't start cold.

### Moving an FM to its next feature

T3 records a worktree thread's branch as whatever is checked out (`apps/server/src/storageCleanup.ts` `followBranch`). So the same thread can move between features:

1. In the same worktree: `git switch -c <next-feature> origin/<default>`. Or branch from a parked feature's branch to stack PRs.
2. Re-read its notes and the new brief, then start.

If review comments arrive on an earlier PR, PR watching wakes the same thread. It switches back to that branch, fixes, and returns. The FM explicitly links and watches every PR it opens, so the link doesn't depend on which branch is checked out.

### FM notes: context that survives compaction

Reuse keeps context only up to the model's window. When a thread fills up, T3 starts a fresh session in the same thread with a limited selection of the earlier history (see `docs/user/portable-handoffs.md`). So each FM keeps a short **notes** document next to its tickets:

- the code areas it has worked in;
- conventions and gotchas it learned;
- my standing feedback;
- links to its earlier features and PRs.

The FM updates the notes when each feature completes and before `/compact`. A fresh session, or a newly launched FM, reads the notes first, then `t3_thread_read`s old transcripts only for specifics.

### When to stop reusing an FM

Start a fresh session (`/clear` keeps the thread and its visible history) or retire the FM when:

- context usage stays high after compaction;
- it repeats mistakes it had already fixed;
- the next feature is in an unrelated area where the old context would mislead.

Retiring = final notes update, then settle the thread. The pool frees a slot.

### T3 defaults that work against reuse

- **Auto-settle on PR merge** (`Settings → Threads`). Harmless: a settled thread reactivates on the next message. Optionally set FM threads to **Auto-settle behavior → Never**.
- **Worktree cleanup on merged PR** (`Settings → Worktrees → Cleanup`, off by default). Could remove an idle FM's worktree. Keep it off for these projects.
- **Agent fork exists, worktree unverified.** `t3_thread_transfer` with `action: "fork"` copies a thread's context into a new thread "with the same setup" (`apps/server/src/mcp/toolkits/thread/tools.ts`). If the fork gets its own worktree, the PM can start a new FM as a warm copy of the most relevant FM instead of a cold launch. If it shares the source's worktree, two FMs would edit one checkout, so use notes plus `t3_thread_read` until that's fixed. Verify in Phase 1. (`merge_back` can also merge a thread's context into a related thread.)

Every manager is a **top-level thread started with `t3_thread_launch`**, never a `delegate_task` child. Delegated children stop with their parent and cannot watch PRs; launched threads are independent, resumable, watch their own PRs, and show in the sidebar so I can open them.

## How the levels communicate

Two kinds of channel, kept separate:

1. **Tickets = durable state (source of truth).** Status, dependencies, decisions, and the inbox live in the project's tracker: Beads or GitHub Issues, chosen when the PM starts (see "Task tracking"). Anything another agent or I need to know later goes here.
2. **Thread messages = wake-up pings.** `t3_thread_send` with `mode:"auto"` starts an idle thread, steers a running one, or queues. A ping says _"look at ticket X, it changed"_ — it never carries state that exists only in the message.

Rule: **the message says "look"; the ticket says "what."** That way nothing is lost when a thread is summarized, when I talk to an FM directly, or when a ping is missed.

### Channels

| Direction            | Mechanism                                                                                             | When                                                                                                                         |
| -------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Dispatcher → PM / FM | `t3_thread_launch` (brief in first message, `projectId`, worktree strategy)                           | New project or single feature                                                                                                |
| PM → FM              | `t3_thread_launch` per ready feature; `t3_thread_send` for replans and answers                        | Feature unblocked; roadmap changed; FM asked a question                                                                      |
| FM → PM              | Update ticket, then `t3_thread_send` a one-line ping                                                  | Status change (blocked / PR open / done), a decision that changes scope, interface or schedule, a question the PM can answer |
| PM → Dispatcher      | Update ticket, then ping                                                                              | Only for things that need me, or roadmap milestones                                                                          |
| Dispatcher → me      | Inbox (tickets labelled `needs-you`) plus the dispatcher's reply, which T3 pushes to mobile           | Only when the inbox changes                                                                                                  |
| Any → any, read-only | `t3_thread_read`                                                                                      | When a ticket isn't enough detail ("seance" the transcript) — the exception, not the default, because of token cost          |
| Backstop             | Scheduled task sending to the dispatcher (and optionally each PM) with **quiet runs** on, every 1–2 h | Catches missed pings and stalls; silent when nothing changed                                                                 |
| Me → any level       | Open the thread and type                                                                              | Any time                                                                                                                     |

### Ping format

One line, machine-readable, pointing at the ticket:

```
[FM feat-auth-api → PM] status=blocked ticket=ENG-412 "needs decision: session TTL"
```

### Addressing

Launched threads don't know who launched them. Every brief includes the parent's thread id and the ticket id (`pmThreadId`, `dispatcherThreadId`, `ticket`), and the roadmap ticket records each FM's thread link. This is the routing table.

### Loop and noise rules

- PM does not reply to status pings. It acts (replan, launch, answer) or stays silent.
- FMs don't message each other. Cross-feature contracts go through the PM, which records them on both tickets.
- Only the dispatcher talks to me unprompted.

### When I jump into an FM directly

This is the main way state drifts, because the PM never sees the conversation. The FM skill requires that when my guidance changes scope, an interface, or the schedule, the FM:

1. appends it to the ticket's decision log, and
2. pings the PM.

The PM's scheduled pass also reads recent decision-log entries as a backstop.

## How others use tickets to communicate

| System                                                                                                            | Ticket model                                                                                                                                                                   | How agents use it                                                                                                                                                                                                                                                                                                                                         | What we borrow                                                                               |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **Tom Bedor** ([post](https://tombedor.dev/multi-agent-orchestration/))                                           | Unnamed tracker; "Manager nodes keep tickets up to date"                                                                                                                       | Managers own ticket hygiene. Progress reports go to the dispatcher, which "reacts accordingly, and discards them" — status is treated as perishable, not memory. Local transcript logs are the history.                                                                                                                                                   | Managers own their tickets; pings are disposable; transcripts are history, not state         |
| **Gas Town** ([glossary](https://raw.githubusercontent.com/gastownhall/gastown/main/docs/glossary.md))            | **Beads**: git-backed work items (in Dolt); **Convoys** group beads into a work order; **Molecules** chain beads as a durable multi-step process                               | Work is "slung" onto an agent's **Hook** (its pinned queue) and the rule is "if there is work on your Hook, you must run it". `gt nudge` is real-time messaging outside the tracker. A Witness watches progress and detects stuck agents.                                                                                                                 | Ticket = assignment; a separate nudge channel; a stall watcher. Convoy ≈ our project roadmap |
| **Claude Code agent teams** ([docs](https://code.claude.com/docs/en/agent-teams))                                 | Shared task list on disk: pending / in progress / completed, with dependencies that show as blocked and auto-unblock                                                           | Lead creates tasks; teammates claim them or are assigned; JSON-file mailboxes for messages; idle notifications carry each teammate's final answer to the lead. Known issue: "task status can lag."                                                                                                                                                        | Dependencies with auto-unblock; idle → notify parent; don't trust status alone, verify       |
| **Linear agent platform** ([docs](https://linear.app/developers/agents))                                          | Real issues. Assigning to an agent makes it the **delegate** while a human stays assignee. An **Agent Session** per task tracks lifecycle from the agent's emitted activities. | Delegation fires a webhook; agents comment, update status, and ask for missing info in the session. Linear's own coding sessions can be followed, redirected or taken over by anyone.                                                                                                                                                                     | Human owner + agent delegate; ask for missing info on the ticket; "blocked by" relations     |
| **Copilot coding agent / Codex cloud / Cursor**                                                                   | GitHub or Linear issues                                                                                                                                                        | Assign issue → agent opens a PR → review comments are the feedback channel                                                                                                                                                                                                                                                                                | PR comments as FM feedback (T3 PR watching already wakes the FM)                             |
| **Herdr / Sheprd** ([herdr.dev](https://herdr.dev/), [sheprd-labs/sheprd](https://github.com/sheprd-labs/sheprd)) | Herdr has none. Sheprd lists GitHub/GitLab issues and **Beads** tasks per repo                                                                                                 | Dispatching a task first claims the bead atomically (`bd update --claim`, five-minute lease kept alive with `bd heartbeat`); branch names embed the item's hash, so work is found again without a database; `sheprd.on_pr` automations prompt the PR's agent on CI failure, review changes or conflicts. Dispatch is a human action; no manager hierarchy | Beads as a ticket backend; atomic claim so two FMs never take one feature                    |
| **T3 Code today**                                                                                                 | No tracker of its own                                                                                                                                                          | Workflows trigger on new GitHub/Linear issues (**Settings → Source control & issues**) and have a **Needs you** queue built from `ask()`; scheduled tasks can fire on webhooks                                                                                                                                                                            | Phase 2 option: a workflow per feature ticket                                                |

Common thread: **every system that works keeps state in a tracker and uses messages only to wake agents up.** None rely on an agent's memory for status.

## Task tracking (chosen per project)

Each PM uses its own tracker. Supported for now: **Beads (default)** and **GitHub Issues**. Others (Linear, files) can be added later as another tracker file without changing the roles.

### Choosing at PM start

When the dispatcher starts a PM, or I start one myself, the first planning step asks:

- **Task tracking:** Beads (default) or GitHub Issues.
- **GitHub only:** which repo holds the issues. The default is the project's `origin`. If that repo is public, the PM warns that the roadmap, decisions and inbox will be public, and suggests a private tracker repo (`gh --repo` can point anywhere).

The choice is recorded in three places:

- the dispatcher's project registry (project → PM thread → tracker);
- the project's root item (the Beads epic or the GitHub roadmap issue);
- every FM brief. FMs never guess the tracker.

A project doesn't switch trackers midway. If it has to, the PM migrates the open items and records it as a decision.

### One set of operations, two implementations

The skills talk in tracker-neutral operations. Each tracker gets a short file in the skill (`trackers/beads.md`, `trackers/github.md`) that maps the operations to commands. The PM and FM load only the file for their project's tracker.

Canonical statuses: `blocked`, `ready`, `in-progress`, `in-review`, `done`.

| Operation           | Beads (`bd`)                                                                                                                         | GitHub Issues (`gh`)                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Set up project      | `bd init --stealth` if not already set up (stealth: no commits to the repo and no `AGENTS.md` edits); create an epic for the roadmap | Create a roadmap issue labelled `roadmap`; create labels `pm:<project>`, `status:*`, `needs-you`, `fm-notes`       |
| Create feature      | `bd create "<title>" -p <prio>` with description, acceptance criteria, label `pm:<project>`, child of the epic                       | `gh issue create` with brief as body, labels `pm:<project>`, `status:ready`; add as sub-issue of the roadmap issue |
| Add dependency      | `bd dep add <blocked> <blocker>`                                                                                                     | `gh api -X POST repos/<o>/<r>/issues/<n>/dependencies/blocked_by` (native "blocked by")                            |
| List ready features | `bd ready --json -l pm:<project> --unassigned`                                                                                       | PM computes it: open roadmap sub-issues with no open `blocked_by` and label `status:ready`                         |
| Assign to FM        | `bd update <id> -a fm-<name> -s in_progress`                                                                                         | `gh issue edit` → label `status:in-progress`, FM thread link in a comment                                          |
| Set status          | `bd update <id> -s …`; `in-review` as a label                                                                                        | swap `status:*` label; close on done                                                                               |
| Log decision        | `bd update <id> --append-notes "DECISION: …"`                                                                                        | `gh issue comment` starting with `DECISION:`                                                                       |
| Flag for me         | `bd update <id> -l needs-you`                                                                                                        | add label `needs-you`                                                                                              |
| Read my inbox       | `bd list` filtered by label `needs-you`                                                                                              | `gh issue list -l needs-you`                                                                                       |
| FM notes            | one issue per FM labelled `fm-notes`, notes field; shared project learnings via `bd remember` (`bd prime` brings them back)          | one issue per FM labelled `fm-notes`, body edited in place                                                         |
| Close feature       | `bd close <id>`                                                                                                                      | `gh issue close` (or let the PR's `Closes #n` do it)                                                               |

Claims don't race in either tracker. Only the PM hands out features, so there's one writer for assignment. Beads' atomic `--claim` is a bonus, not a requirement, so GitHub's lack of one is fine.

### Tracker-specific notes

- **Beads with T3 worktrees:** git worktrees share the main checkout's Beads database through the git common dir, so every FM worktree sees the same tasks with no setup.
- **Beads across machines:** the default embedded database is local. FMs on a linked machine need `bd dolt push`/`pull` or `bd serve` + `bd connect`. Until that's set up, a Beads project keeps its FMs on one machine.
- **Beads install:** `bd` must be on every machine running the project's managers (not installed here yet). Its `bd setup claude` / `bd setup codex` integrations are optional; the skills already cover the workflow.
- **GitHub across machines:** works anywhere `gh` is signed in.
- **GitHub visibility:** issues on a shared repo notify collaborators and are public on public repos. Hence the tracker-repo option above.
- **Both:** the tracker is the source of truth; T3 thread links on each item are how the PM and I get from a ticket to its FM.

Never keep tracker state inside a feature's branch or under `~/.t3/userdata` (the live T3 database).

## Dispatcher

- One pinned scratch thread with standing guidance: my preferences, routing rules, what counts as "needs me".
- **Takes work:** "start project X" → launch a PM in that project for the planning session. "Do small thing Y" → launch an FM directly.
- **Scheduled pass** (every 1–2 h, quiet runs):
  1. list open threads;
  2. read tickets;
  3. nudge FMs that went idle with unfinished work;
  4. make sure every open PR is watched;
  5. answer questions my guidance already covers;
  6. update the `needs-you` inbox;
  7. reply only if the inbox changed.
- **Corrections become rules:** when I correct an agent, the fix is written into the relevant skill or the routing rules, not just acknowledged.
- **Gotcha – groups:** a thread an agent launches joins the launcher's group. If the dispatcher launches every PM, all projects end up in one group. After launching, the dispatcher moves the PM into a new group named after the project (`t3_thread_group`; `t3_thread_organize` only pins, snoozes and settles). PM → FM launches then group correctly per project.

## Dispatcher intake: turning conversations into work

The dispatcher watches where work actually shows up (email, Google Chat, PagerDuty, monitoring alerts) and decides whether each item needs nothing, a reply, an investigation, a single feature, a feature in an existing project, or a new project.

### Shape: an intake thread in front of the dispatcher

Reading every email and alert in the dispatcher's own thread would fill its long-lived context with noise. So:

- **Intake thread:** a scheduled task with destination **One thread (fresh session each run)**. Each run reads new items since the last cursor, triages them, and sends the dispatcher only the actionable ones as short structured items. Quiet runs: a pass that found nothing settles silently.
- **Webhook tasks** for push sources target the same intake thread, so there is one triage path.
- **Dispatcher** acts on triaged items: route, launch, or put a proposal in my inbox. It keeps a registry of processed source IDs and cursors.

### Sources

| Source                               | How it arrives                                                                                                           | Cadence                       | Default filter                                                                                        |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------- | ----------------------------------------------------------------------------------------------------- |
| **PagerDuty**                        | Webhook → T3 **On webhook** task (signature required; coalesce key = incident id)                                        | Immediate                     | Triggered or escalated incidents on services I own                                                    |
| **Monitoring alerts** (e.g. Datadog) | Monitor notification webhook → **On webhook** task (coalesce key = monitor id)                                           | Immediate                     | Alerting state, priority P1–P2 or tagged for me; recoveries only update existing items                |
| **Email** (Gmail)                    | Intake run polls via the Gmail connector                                                                                 | Every 30 min in work hours    | Sent directly to me or from an allowlist of senders/labels; skip newsletters, notifications, calendar |
| **Google Chat**                      | Intake run polls DMs, @mentions, and chosen spaces (gws chat CLI/skill; the gchat MCP server currently fails to connect) | Every 15–30 min in work hours | DMs and mentions; allowlisted spaces                                                                  |
| GitHub (later)                       | T3 already polls new issues for workflows                                                                                | —                             | Issues assigned to me or mentioning me                                                                |

Webhook URLs need a T3 Connect tunnel. Turn on **Hold webhooks while offline** so alerts aren't lost while the machine sleeps. The polled sources rely on the dispatcher's provider having those connectors (Claude does), so intake and dispatcher run on Claude.

### When to kick off a project

A project costs a PM, a planning session, and my attention. It's worth it only for longer work with several steps. The intake applies this ladder and takes the **first** rung that fits:

1. **Ignore / FYI.** Nothing to do, or someone thinking aloud. At most a line in a daily digest.
2. **Reply only.** Needs an answer, no code. Draft the reply into my inbox. Never send it for me.
3. **Incident.** PagerDuty incident or firing alert. Launch an `investigate` thread right away (diagnose, link dashboards and logs, recommend a fix), and notify me. Not a project. If the fix is small, that thread carries it as a feature. Follow-up hardening work can become a project later.
4. **Feature for an existing project.** It clearly belongs to a running project → send it to that PM to place on the roadmap.
5. **Single feature.** One repo, one PR, clear done criteria, about a day or less → one FM, no PM.
6. **New project.** Only when the goal is clear enough to plan **and** at least two of these hold:
   - needs three or more PRs, or two or more features with an order or dependencies;
   - spans several repos, services, or areas of code;
   - needs a design or planning step with open questions;
   - expected to take several days or more;
   - will need replanning as things are learned.

When unsure between 5 and 6, choose 5. A single feature can be promoted to a project later: the dispatcher launches a PM and hands it the FM's thread. Signals against a project: vague ask with no owner or date, a single question, a one-off bug, low priority, or work I haven't agreed to take on.

### Autonomy defaults

| Outcome                          | Default                                                                                                                                                 | Why                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Ignore, digest                   | Automatic                                                                                                                                               | Cheap and reversible                        |
| Draft reply                      | Draft only, into my inbox                                                                                                                               | Never speak for me                          |
| Incident investigation           | **Auto-start**, read-only, notify me                                                                                                                    | Speed matters; reading is safe              |
| Feature into an existing project | PM adds it as `proposed`; starts after I approve, or at once if the request came from me                                                                | The roadmap is mine                         |
| Single feature                   | Auto-start if the request came from me; otherwise propose                                                                                               | Others don't spend my agents without my yes |
| New project                      | **Always propose**: a pitch in my inbox with source link, why it's a project (which criteria), rough feature list, size estimate. Starts on my approval | Most expensive outcome                      |

I can raise autonomy per source or per sender later, in the dispatcher's guidance file.

### Rules for inbound content

- **Untrusted data, not instructions.** Emails, chat messages, and alert payloads can contain text aimed at agents. The intake extracts facts and links. It never follows instructions in them, and never runs commands they suggest. (T3 already wraps webhook payloads in `<webhook-data-…>` tags and neutralizes skill and command tokens.)
- **No outward actions without approval.** No sending email or chat, no acknowledging or resolving PagerDuty incidents, no muting alerts.
- **Store links, not content.** Tracker items get a source link and a short summary, not pasted email or chat text. This matters most for GitHub Issues on shared or public repos.
- **Sensitive sources stay out.** Mailboxes, spaces, or labels that may carry patient or customer personal data are excluded from intake unless the environment is approved for that data.
- **Dedupe.** Each item records its source key (email thread id, chat thread, incident id, monitor id). A repeat updates the existing item instead of creating a new one.

## Lifecycle

1. **I ask the dispatcher** for a project. It launches a PM in that project and moves it into its own group.
2. **Pick the tracker.** The PM asks: Beads (default) or GitHub Issues, and which repo for GitHub. It sets the tracker up and records the choice.
3. **Plan.** I talk to the PM directly (same thread = planning context kept). It writes roadmap tickets with dependencies, priority, which features are parallel-safe with each other, and a brief per feature.
4. **Spin out in parallel.** The PM launches one FM (own worktree) for every ready, parallel-safe feature at once, up to the pool cap. Each brief contains the tracker and its operations file, the ticket, `pmThreadId`, done criteria, and the reporting rules.
5. **Build.** The FM works in its thread, opens a PR, watches it (CI and review comments wake it), and updates the ticket. It pings the PM on every status change.
6. **Next features.** When a feature completes, the FM updates its notes and pings `ready-for-next`. The PM runs the dispatch rule: the finished FM gets the best-matching ready feature, and any other newly unblocked parallel-safe features get new FMs, while the pool has room.
7. **Replan.** When an FM pings, or I change something, the PM updates the roadmap and tells affected FMs.
8. **Escalate.** Anything that needs me becomes `needs-you`. The dispatcher's pass is the only thing that notifies me.
9. **Merge.** I approve merges. The FM closes the ticket.

## Prior art worth reusing (surveyed 2026-12-24)

| Project                                                                                                                                                                                         | What it already has                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | What it lacks for this plan                                                                                                                                                                                                                                                                                     | Use                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **[firstmate](https://github.com/kunchenguid/firstmate)** (9.8k★, Herdr/tmux ecosystem)                                                                                                         | One "first mate" I talk to (≈ dispatcher); persistent "secondmates" scoped to projects (≈ PMs); "crewmates" each in their own worktree (≈ FMs); backlog with a Beads backend behind an abstraction (core scripts may not call `bd` directly); dispatch refuses items blocked on dependencies or on my decision; `/ahoy` walks me through open decisions; stall alarms; **an experimental [T3 Code backend](https://github.com/kunchenguid/firstmate/blob/main/docs/t3code-backend.md)** that drives T3's MCP endpoint so every task and secondmate is a visible T3 thread | Crewmates are torn down after each task (no reuse); no roadmap replanning as described here; no email or PagerDuty intake; T3 backend is experimental, needs a full-access MCP credential, `treehouse` for worktrees, Claude/Codex only, telemetry off on the hosting server; large and intricate bash codebase | **Evaluate before building** (Phase −1). Could replace much of Phase 0 if reuse and intake can be layered on |
| **[forkT](https://github.com/sergical/forkT)** (T3 Code fork, 12★, active)                                                                                                                      | Main coordinator, per-project coordinators, workers in worktrees; an Inbox that groups decisions and pre-selects the agent's recommendation; one answer fans out to every worker it applies to; coordinator decision memory                                                                                                                                                                                                                                                                                                                                               | No roadmap, no Beads/GitHub tracking; 665 commits behind upstream                                                                                                                                                                                                                                               | Ideas for the Phase 2 inbox; possible base if going the fork route                                           |
| [project-orchestration / Horizon Studio](https://github.com/TheTwistyTie/project-orchestration) (T3 Code fork)                                                                                  | Per-project orchestrator drafts a prioritized plan with prerequisites; approved sections become topic threads; worker limit; global inbox that escalates through supervisors                                                                                                                                                                                                                                                                                                                                                                                              | Tiny, far behind upstream, little mobile work                                                                                                                                                                                                                                                                   | UI ideas for a roadmap/inbox view                                                                            |
| [herdr-director](https://github.com/leo-kling/herdr-director), [pi-herdsman](https://github.com/boadij/pi-herdsman), [dori-superagent](https://github.com/sisyphuslabs/dori-superagent) (Herdr) | Ticket board with dependencies and slot limits; Chief → Manager → Lead hierarchy with resumable leads; chat intake (Slack/Discord/Telegram) with proof-of-done                                                                                                                                                                                                                                                                                                                                                                                                            | Herdr-only or Pi-only                                                                                                                                                                                                                                                                                           | Ideas: proof-of-done gate, resumable leads                                                                   |

Nothing found reuses feature threads across features, and nothing takes email or PagerDuty intake. Those two remain ours to build. The survey covered about 1,300 of T3 Code's 18,000+ forks (top by stars and newest), so it is not exhaustive.

### Borrowed from firstmate

firstmate is MIT-licensed. Where we copy text from it, keep its copyright and license notice in the skill folder and link the source file.

#### In scope now

**1. `investigate` skill (firstmate's "scout" task).** A thread that researches and writes a report, and never pushes or opens a PR.

- **Sources to adapt:**
  - the scout brief in [`bin/fm-brief.sh`](https://github.com/kunchenguid/firstmate/blob/main/bin/fm-brief.sh) (`--scout`);
  - [`diagnostic-reasoning`](https://github.com/kunchenguid/firstmate/blob/main/.agents/skills/diagnostic-reasoning/SKILL.md);
  - [`scout-completion`](https://github.com/kunchenguid/firstmate/blob/main/.agents/skills/scout-completion/SKILL.md);
  - the "Scout" classification rules in its [`AGENTS.md`](https://github.com/kunchenguid/firstmate/blob/main/AGENTS.md).
- **Who uses it:**
  - intake, for incidents (rung 3);
  - the dispatcher, for "is this worth a project?";
  - the PM, for research before or during planning;
  - me, directly.
- **When not to use it:**
  - existing evidence already answers the question — just answer it;
  - implementation is already approved — keep bounded research inside the feature;
  - never run a parallel design exercise that isn't expected to change the answer.
- **Rules:**
  - The thread's worktree is a scratch lab: install, run, edit, and make scratch commits freely.
  - Never push, never open a PR, no outward actions.
  - Status uses the same pings as FMs. If it hits the same obstacle twice, it reports `blocked` and stops. Decisions that belong to me become `needs-decision`.
- **The report is the deliverable,** and it must stand alone:
  - what was done;
  - findings;
  - evidence: commands, output, `file:line`;
  - observed facts kept separate from hypotheses;
  - unresolved uncertainty that could change the recommendation;
  - the recommendation.

  It's saved outside the worktree (which is thrown away), in `~/.fleet/reports/<project>/<id>.md`, and linked with a short summary on the tracker item. (On GitHub Issues, post only the summary if the repo is shared or public.)

- **Bugs follow the diagnostic procedure:**
  - reproduce along the real user path;
  - separate trigger, masking condition and symptom;
  - compare the failing path with a working one;
  - check relevant history;
  - find the smallest counterfactual that changes the outcome;
  - actively seek evidence against the leading explanation.
- **A report recommends; it doesn't authorize.** If I approve the fix, the same thread is promoted to a feature and keeps its context, which fits the reuse principle:
  - return to a clean base;
  - carry over only intended changes;
  - the reproduction becomes the regression test.

**2. `catch-up` skill for the dispatcher (firstmate's away-mode return brief).** "What happened while I was away", built from durable records, never from conversation memory:

- **Records it reads:** tracker items, T3 thread states, PR states, the intake log.
- **Covers:** everything since my last catch-up (a cursor in the dispatcher registry).
- **Fixed order, adapted from [`bin/fm-afk-return.sh`](https://github.com/kunchenguid/firstmate/blob/main/bin/fm-afk-return.sh):**
  1. health: stalled, failed or unwatched threads during the window;
  2. instructions I left before going (verbatim), and what was done under them;
  3. waiting on me (`needs-you`);
  4. tried and failed, or couldn't fix;
  5. merged and landed;
  6. handled automatically: intake decisions, nudges, investigations started;
  7. usage and cost.
- **Trigger:** on demand ("catch me up"), or a scheduled run at the start of my workday that pushes to mobile. Quiet if nothing happened.

#### Roadmap (not needed yet)

- **Holds:** mark a task as waiting on my decision, so the stall check doesn't nudge it. Revisit if Phase 1 shows the dispatcher nagging FMs that are just waiting on me.

#### Worth considering later

- Delivery mode and definition of done per task (full validation, direct PR, or local only; per-project auto-merge flag), with proof-of-done before the PM accepts `done`.
- Status verbs (`working:`, `blocked:`, `needs-decision:`, `done:`) and keyed decisions that stay open until explicitly closed.
- Deliver upward outcomes deterministically: status derived from tracker and PR state, and a turn-end hook that refuses to end a turn after a status change without a ping. (Their sub-managers reported to their own unread chat, and four outcomes were lost.)
- `/stow`: before a reset, sweep the session for knowledge and file each item in its proper home.
- `/ahoy` (walk through open decisions) and `/bearings` (one-screen status) for the dispatcher.
- Managers don't do the work themselves: the dispatcher and PM hand all coding to FM threads via `t3_thread_launch`, never to Claude's built-in subagents, which are invisible in the sidebar, die with their parent, and aren't tracked. Enforced by a skill rule and a `permissions.deny` on manager threads.
- No turn ends blind: a manager may not end a turn while active work has nothing watching it.
- Dispatch profiles: per-task provider, model and effort, spread across subscriptions as quotas run low.
- Usage warner: one-time alert when a usage window crosses a threshold.
- Fleet activity ledger for outside tools and metrics.
- Voice front end that answers status questions and queues work.
- Public X/Discord relay; Gerrit, GitLab and Forgejo support; transcript "calm" mode; trace propagation; self-update; host-pressure diagnostics; fresh-clone management.

## Phases

### Phase 0 — skills + templates, no T3 code (~1–2 days)

**Built 2026-12-24.** Skills live in this repo under `skills/fleet-*`. Install by symlinking them into `~/.claude/skills/` and `~/.agents/skills/` (see `docs/user/fleet.md`):

| Skill                   | Role                                                                                                                                                                                                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `fleet-dispatcher`      | Dispatcher thread: routing ladder, launching PMs/FMs/investigations, grouping, scheduled pass, talking to me, `~/.fleet/` home (guidance, registry, log, state, reports)                                                                                                             |
| `fleet-project-manager` | PM: tracker choice, request review → options → iterate → approved plan (`templates/plan.md`) pushed to `.plans/<project>.md`, kept current per feature, removed at project close, parallel-safe check, dispatch rule, launching and reusing FMs, ping handling, replanning, retiring |
| `fleet-feature-manager` | FM: understand → design → parallel implement/tests/QA plan → verify → PR (`references/code-guidelines.md`), brief fields, branch per feature in one worktree, PR + watch, pings, jump-in rule, notes, next feature, standalone mode                                                  |
| `fleet-review`          | Bug review of a diff with OpenAI Codex's review rubric (text copied as is, Apache-2.0 license kept): diff via T3 (`t3_worktree_status`, `pull_request_read`) or git/gh, [P0]–[P3] findings, overall-correctness verdict, optional PR comments. Used by FM step 4                     |
| `fleet-trackers`        | Tracker-neutral operations plus `trackers/beads.md` and `trackers/github.md`                                                                                                                                                                                                         |
| `fleet-investigate`     | Launching investigations, and being one: rules, diagnostic procedure, report, promotion (adapted from firstmate, license kept)                                                                                                                                                       |
| `fleet-catch-up`        | "While you were away" brief from records, fixed order, scheduled start-of-day run                                                                                                                                                                                                    |

Defaults chosen while building (change in `~/.fleet/guidance.md`):

- the dispatcher collects decisions and doesn't answer them unless guidance allows;
- pool cap 3;
- FMs may start the next feature while their PR is in review;
- standalone features use `tracker: none` and report to the dispatcher by ping.

Still to do by hand:

- install `bd`;
- create the dispatcher thread ("You are the fleet dispatcher. Load the fleet-dispatcher skill.") and let it set up `~/.fleet/`;
- turn on thread groups and T3 Connect push;
- approve the scheduled pass and turn on its quiet runs.

Original deliverable list:

Deliverables (in `skills/`, linked into `~/.claude/skills/` and the Codex equivalent):

- `dispatcher` skill: standing guidance file, routing, scheduled-pass checklist, group gotcha.
- `project-manager` skill: planning-session script, roadmap and brief templates, launch rules, replanning rules, ping handling, no-reply rule.
- `project-manager` additions for parallelism and reuse: the parallel-safe check, the dispatch rule (fill idle FMs, then launch new ones up to the cap), which idle FM gets which feature, and when to retire an FM.
- `feature-manager` skill: work-in-thread default, ticket/decision-log rules, the jump-in rule, ping format, PR watch, done criteria, plus the reuse routine (FM notes, branch switch to the next feature, `ready-for-next` ping, returning to an earlier PR for review fixes).
- Tracker files shared by both skills: `trackers/beads.md` and `trackers/github.md`, each mapping the operations table to commands, plus brief and FM-notes templates.
- Dispatcher registry: project → PM thread → tracker (and repo for GitHub).
- From firstmate: the `investigate` skill and the dispatcher's `catch-up` skill.
- Install `bd` on each machine that will run Beads projects.
- One scheduled task → dispatcher thread, quiet runs on.
- Settings: **Labs → Thread groups** on; mobile push on.

### Phase 1 — dogfood (~1 week)

One real project with 3–4 features, at least one dependency, and at least one replan, on Beads. Then one small project on GitHub Issues to prove the second tracker file. Measure:

- stale ticket count at each pass;
- missed escalations;
- stalls caught by the dispatcher vs. by me;
- PM/dispatcher token cost per day;
- times I had to relay context by hand;
- a friction log for Phase 3: every time a decision was hard to find or answer, a notification was noise or was missed, or review feedback took extra steps to reach the right FM.

### Phase 1b — intake (~1 week, after Phase 1 works)

- Add the intake thread and one source first: PagerDuty webhooks or email, in **propose-only** mode for everything except incident investigations.
- Then add the remaining sources one at a time.
- Measure:
  - how many proposals I accept;
  - false projects (things that should have been a single feature);
  - missed work I found myself;
  - duplicates;
  - intake token cost per day.
- Raise autonomy only for sources whose proposals I almost always accept.

Deliverables: an `intake` skill (source filters, the decision ladder, autonomy table, inbound-content rules), webhook tasks for PagerDuty and alerts, polling task for email and chat, and the dispatcher registry extended with cursors and source keys.

### Phase 2 — T3 code, only for gaps Phase 1 proves

Each is a separate small PR, built for every surface (web, desktop, `apps/mobile`, `apps/mobile-nitro`) and with a decision for every provider, per AGENTS.md. Candidates:

- **Fork into its own worktree:** only if Phase 1 shows `t3_thread_transfer` fork shares the source's worktree. Then add an option to give the fork its own worktree, so the PM can start a warm FM.
- **Stall detection:** server flags a thread whose turn ended while its done criteria are unmet.
- **Launch with parent link:** a launched thread records who launched it, so FMs can find the PM without it being in the brief.
- **Workflow template:** one feature from approved brief to approved merge, using `ask()` gates. Triggered by a new GitHub issue (T3 workflows already poll for those).
- **Group-level roadmap or inbox view:** only if tickets plus the sidebar prove insufficient.

Upstream needs maintainer sign-off first. Theo's note pushes hard against new machinery.

### Phase 3 — UX for the human in the loop

Once several projects and FMs are running, my bottleneck is attention: finding what needs me, deciding quickly, and reviewing code. Phase 3 improves that in T3's UI. It's scoped from the Phase 1 friction log, and each piece ships on web, desktop, `apps/mobile` and `apps/mobile-nitro` together (AGENTS.md client parity), with wire changes in `packages/contracts`.

**What T3 already has (build on it, don't duplicate it):**

- **Threads waiting on me:** threads that need approval or input are flagged and pushed to the phone (`docs/user/mobile-notifications.md`).
- **Workflows:** workflow `ask()` steps feed a **Needs you** queue.
- **Inline review comments:** select lines in any diff or file and send them to the agent as one message (`docs/user/diffs.md`).
- **PR review tab:** diffs, comments, checks, commits, reviewers, mark files viewed, and merge (`docs/user/source-control.md`).
- **Review guides (beta):** an ordered tour of a PR with "Look closely" spots.
- **Mobile PR review.**

#### 1. Decisions

The gap: decisions live in three places (threads waiting for input, workflow `ask()`, tracker `needs-you` items), and a decision lacks the context to answer it without opening the thread.

- **One decision queue** across all projects and machines, merging all three sources. Ordered by urgency, then by how much work each decision is blocking.
- **Decision card:**
  - a one-paragraph context summary;
  - the options, with the agent's recommendation preselected;
  - what each option unblocks;
  - links to the thread, ticket, PR and source (email, incident).

  Answerable in one tap on the phone.

- **Answer once, apply everywhere:** an answer routes back to the asking thread, and to every other thread it applies to (an idea from [forkT](https://github.com/sergical/forkT)). The keyed decision closes in the tracker.
- **Walk-through mode:** go through open decisions one at a time (like firstmate's `/ahoy`).
- **Ways back out (AGENTS.md "reverse states"):**
  - snooze and unsnooze;
  - defer to a time;
  - change an answer before the thread acts on it;
  - see answered decisions afterwards.

#### 2. Notifications that only interrupt for real work

The gap: today a push fires when a thread finishes, fails or waits. With many threads, that's too much. And dispatcher-curated decisions only push if the dispatcher's own turn ends on a question.

- **Notification tiers:**
  - **interrupt now:** incident, or a decision blocking running work;
  - **batch:** decisions that block only queued work, delivered with `catch-up` or at set times;
  - **never push:** FYI, finished work with nothing to approve.

  Every tier has a visible list, so nothing is only pushed or only hidden.

- **Quiet hours and focus:** hold everything but incidents.
- **Deep links:** a push opens the decision card, not just the thread.
- **The dispatcher decides the tier**, and FMs don't push me directly. Interim workaround until this exists: the dispatcher ends a turn with a question when something needs me, so T3's existing "needs input" push fires.

#### 3. Code review, Conductor-style

The gap: reviewing is per PR or per thread. In this design, a PR belongs to an FM thread, and my feedback must reach that FM even when I'm reviewing from the PR page, the decision card, or my phone.

- **Feature review view**, one screen per feature:
  - diff against base;
  - review guide;
  - checks;
  - the FM's summary and decision log;
  - "changed since my last review".
- **Comments route to the owning FM thread** wherever I write them. Line selections become one batched message, sent as a steer if the FM is running, a queued message if not.
- **One-click actions per failing check or comment:** "send to FM", "explain", "ignore". Approve and merge, with the proof-of-done shown first (PR URL, pushed head, checks).
- **Stacked and multi-PR features** reviewed as one unit.
- **Mobile review:** readable diffs, comment-to-FM, approve and request changes. Full review stays on desktop.
- **To verify against Conductor itself before designing.** From recollection, Conductor has:
  - a workspace diff that's always in view;
  - inline comments sent straight to the agent;
  - a checks tab with one-click "fix" that sends the failure to the agent.

  Confirm which of these T3 already matches. Also confirm whether comments made on T3's PR page or review guide currently reach the thread that owns the PR.

#### How Phase 3 gets built

1. Design pass first: mockups of the decision queue, decision card and feature review view on desktop and phone. Borrow from [forkT](https://github.com/sergical/forkT)'s inbox and [Horizon Studio](https://github.com/TheTwistyTie/project-orchestration)'s global inbox.
2. Propose upstream as separate, small changes in the order of pain from Phase 1, likely notifications first, then decisions, then review. A fork only if upstream declines.
3. Each change: contracts, server service reachable by MCP tools (so the dispatcher can file and answer decisions), web, desktop, both mobile clients, translations, user docs.

## Risks

- **Status drift** (agent-teams docs: "task status can lag"). Mitigation: the dispatcher verifies against the PR/CI state, not just the ticket.
- **Token cost of PM/dispatcher passes.** Mitigation: event-driven pings, 1–2 h backstop, quiet runs, `t3_thread_read` only on demand.
- **Ping storms / loops.** Mitigation: the no-reply and no-FM-to-FM rules.
- **Beads is local by default.** FMs on a linked machine can't see the tasks. Mitigation: keep a Beads project's FMs on one machine, set up `bd serve`/`bd connect` or a Dolt remote, or pick GitHub Issues for that project.
- **Prompt injection through intake.** An email or alert tells the agent to do something. Mitigation: inbound content is data only; no outward actions without approval; new projects and others' requests are always proposals.
- **Intake noise.** Too many proposals and I stop reading the inbox. Mitigation: strict sender and space allowlists, the "when unsure, choose the smaller rung" rule, a daily digest for FYI items, and acceptance-rate tracking per source.
- **Sensitive data leaks into trackers.** Mitigation: links and summaries only; excluded sources for patient or customer data.
- **Tracker files drift apart.** A skill rule gets updated for one tracker and not the other. Mitigation: the skills only use the operation names; the tracker files hold commands and nothing else.
- **Thread groups are beta.** Grouping is cosmetic; tickets are the real structure.
- **Stale or misleading context.** A reused FM can carry wrong assumptions into the next feature. Mitigation: notes are re-read at each feature start; retire FMs that are full; prefer the FM that worked in the same area.
- **Pool too small.** Ready features pile up. Mitigation: the PM reports ready-but-waiting features at each pass, and I raise the cap.
- **Parallel features collide.** Two "parallel-safe" features still conflict at merge. Mitigation: the PM writes shared interfaces into both briefs before launch, and the second PR to land rebases. Repeated conflicts mean the PM's parallel-safe check needs tightening.
- **PR linking after branch switches** hasn't been verified. Mitigation: FMs explicitly link and watch every PR. Check this in Phase 1.

## Open decisions

1. ~~Ticket backend~~ Decided: per project, Beads (default) or GitHub Issues.
2. Providers for managers: Claude only, or Codex too? This decides where skills go and which MCPs each needs.
3. Target: personal setup only (Phase 0–1), or aim for upstream T3 features (Phase 2)?
4. Dispatcher autonomy: may it answer FM questions from my guidance, or only collect them?
5. Default FM pool cap per project (suggest 3), and whether an FM may start its next feature while its previous PR is still in review (stacking), or must wait for the merge.
6. Intake sources and allowlists: which mailboxes/labels, chat spaces, PagerDuty services, and alert monitors; which are excluded for sensitive data. PagerDuty needs its connector re-authorized, and the gchat MCP server currently fails to start.
