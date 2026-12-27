---
name: fleet-catch-up
description: Give the user a "what happened while you were away" brief across all fleet projects, built from durable records (trackers, T3 thread states, PR states, the dispatcher's log), never from conversation memory. Use in the fleet dispatcher thread when the user says "catch me up", "what did I miss", "I'm back", or on the scheduled start-of-day catch-up run.
---

# Fleet catch-up

Adapted from the return brief in firstmate's `bin/fm-afk-return.sh` (kunchenguid/firstmate at `ed7ea46a`, MIT; license text in [`fleet-investigate/LICENSE-firstmate`](../fleet-investigate/LICENSE-firstmate)).

Run this in the dispatcher thread. Load `fleet-trackers` for tracker reads.

## Window

- From `state.json` `lastCatchUp` (or the start of today if missing) to now. Say the window in the first line, in the user's time zone.
- If the user said when they left ("I was out since Tuesday"), use that instead.

## Gather from records only

Don't rely on what you remember from this conversation: it may be compacted or incomplete. Read:

1. `~/.fleet/guidance.md`, `registry.md`, `state.json`, and `log.md` entries inside the window.
2. `t3_thread_list` with `allProjects: true` for fleet threads (titles starting `PM ·`, `fm-`, `investigate ·`): their status and last activity.
3. For each project in the registry: `list-flagged` and `list-items`, plus decision-log entries dated inside the window.
4. PRs referenced by items or registry rows: `gh pr view <url> --json state,mergedAt,statusCheckRollup,reviewDecision`.
5. Investigation reports written inside the window.

## Brief order (fixed)

Skip empty sections entirely. Keep each item to one line with a link (thread, item, or PR).

1. **Health.** Threads that failed, stalled (in-progress item with an idle thread and no PR), or have an open PR that isn't watched. Say what was done about each.
2. **Your instructions.** Anything the user asked before leaving (quote it from `log.md` or the dispatcher thread), and what was done under it.
3. **Waiting on you.** Every open `needs-you` item, most blocking first: project, question, options, recommendation. This is the part the user must act on.
4. **Tried and failed.** Work that failed or couldn't be fixed, and why.
5. **Landed.** Merged PRs and finished investigations, with one-line outcomes.
6. **Handled for you.** Decisions answered from guidance, nudges sent, FMs launched or retired, investigations started.
7. **Usage.** Number of active threads; any usage-limit or cost signals seen.

End with the single most useful next step (usually: answer the top item in "Waiting on you").

## After

- Set `state.json` `lastCatchUp` to now. Append `catch-up delivered` to `log.md`.
- If the user answers decisions in reply, relay each answer to the right PM or FM and `clear-flag`, as the dispatcher skill describes.

## Scheduled start-of-day run

With the user's OK, create it once from the dispatcher thread: `schedule_task` with `bindToCurrentThread: true`, `schedule: { type: "fixed_time", timeOfDay: "08:30", weekdays: [1,2,3,4,5] }`, `title: "Fleet catch-up"`, `prompt: "Run the fleet-catch-up skill."`.

**Quiet when nothing happened:** if every section is empty, end the turn without writing any message, so no push fires.
