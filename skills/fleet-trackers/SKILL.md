---
name: fleet-trackers
description: Tracker-neutral operations (create feature, add dependency, list ready, assign, set status, log decision, flag for me, FM notes, close) used by the fleet dispatcher, project manager, feature manager and investigate skills, with one command file per tracker (Beads default, GitHub Issues). Load it whenever a fleet skill says to use a tracker operation.
---

# Fleet trackers

Fleet skills never call a tracker directly. They name one of the operations below, and you run it with the commands in the file for the project's tracker:

- Beads (default): [trackers/beads.md](trackers/beads.md)
- GitHub Issues: [trackers/github.md](trackers/github.md)

Read only the file for the project's tracker. The tracker is fixed when the project manager starts and is written in every brief as `tracker:`. Never guess it. If a brief has no `tracker:` line, ask the thread that sent the brief.

The tracker is the source of truth. Thread messages only say "look at item X". Anything another agent or the user needs later goes into the tracker, never only into a message.

## Canonical statuses

`proposed`, `ready`, `blocked`, `in-progress`, `in-review`, `done`.

- `proposed`: on the roadmap, not yet approved to start.
- `ready`: approved, and every blocker is done.
- `blocked`: waiting on another item or on a decision.
- `in-progress`: assigned to an FM, being built.
- `in-review`: PR open, waiting on review or checks.
- `done`: merged (or, for an investigation, report delivered).

## Labels used everywhere

- `pm:<project>`: every item in the project.
- `needs-you`: something only the user can decide. Every `needs-you` item must say, in its latest decision-log entry, what the decision is and what the options are.
- `fm-notes`: the one notes item per FM.
- `investigation`: an investigate task.

## Operations

| Operation                    | Meaning                                                                                                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `setup-project`              | Create the project's root item and labels. Record `tracker`, `root`, and (GitHub) `repo` in the root item.                                 |
| `create-feature`             | Create a feature item under the root with title, brief (description), acceptance criteria, priority, status `proposed` or `ready`.         |
| `add-dependency`             | Make one item wait for another.                                                                                                            |
| `list-ready`                 | Items in this project with status `ready`, no open blockers, and no FM assigned.                                                           |
| `list-items`                 | All open items in this project with status, assignee, labels.                                                                              |
| `assign`                     | Give an item to an FM: assignee `fm-<name>`, status `in-progress`, FM thread link recorded on the item.                                    |
| `set-status`                 | Change an item's canonical status.                                                                                                         |
| `log-decision`               | Append a dated `DECISION:` entry to the item's decision log. Never rewrite old entries.                                                    |
| `flag-for-user`              | Add `needs-you` and log the question as a decision entry (`DECISION (open): …` with options).                                              |
| `clear-flag`                 | Remove `needs-you` and log the answer (`DECISION: answered …`).                                                                            |
| `list-flagged`               | Items labelled `needs-you`, across the project.                                                                                            |
| `read-plan` / `write-plan`   | The project's approved implementation plan, stored on the root item. `write-plan` replaces it whole; log what changed with `log-decision`. |
| `read-notes` / `write-notes` | The FM's notes item (`fm-notes`, titled `FM notes: fm-<name>`). Create it on first write.                                                  |
| `attach-report`              | Link an investigation report path and a short summary on the item.                                                                         |
| `close`                      | Mark the item `done` and close it with a one-line reason.                                                                                  |

## Safety

- Store links and short summaries, never pasted email, chat or alert text, and never secrets or personal data.
- On GitHub, check the tracker repo's visibility before writing. A public repo makes everything you write public.
