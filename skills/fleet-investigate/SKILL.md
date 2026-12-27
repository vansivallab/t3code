---
name: fleet-investigate
description: Run or launch a fleet investigation — a T3 Code thread that researches, reproduces or diagnoses something in a scratch worktree and delivers a standalone written report, never a PR. Use for incident diagnosis, "is this worth a project?" research, pre-planning unknowns, audits, or when a message says "You are a fleet investigation" or contains a fleet investigate brief.
---

# Fleet investigate

An investigation produces knowledge, not code changes. Its deliverable is a written report that stands on its own. The thread's worktree is a scratch lab; everything in it may be thrown away, so anything worth keeping goes in the report.

Adapted from firstmate's scout tasks (`bin/fm-brief.sh --scout`, `.agents/skills/diagnostic-reasoning`, `.agents/skills/scout-completion`, and the Scout rules in `AGENTS.md`; kunchenguid/firstmate at `ed7ea46a`), MIT-licensed; see [LICENSE-firstmate](LICENSE-firstmate).

## Part A — for whoever wants an investigation (dispatcher, PM, user)

**Launch one when** research, a reproduction, or a diagnosis could materially change whether or what to build, or when someone explicitly wants a report.

**Don't launch one when:**

- existing evidence already answers the question: just answer it;
- implementation is already approved: keep bounded research inside the feature;
- it would be a parallel design exercise not expected to change the answer.

**To launch:**

1. Fill [templates/brief.md](templates/brief.md). Choose an id: the tracker item if there is one, else `inv-<YYYYMMDD>-<slug>`.
2. `t3_thread_launch` with:
   - `title: investigate · <short question>`
   - `projectId`
   - `workspaceStrategy: { type: "worktree", baseRef: "origin/<default>", startFromOrigin: true }`
   - `message`: the brief

   With no relevant repo, use `scratch: true` instead of `projectId` and `workspaceStrategy`.

3. Record it: in the registry (dispatcher) or as an item labelled `investigation` (PM, via `create-feature` + label).

**When the report arrives:**

- Read the report and relay the findings.
- The report is the artifact; close the item with `attach-report` and `close`.
- **A report recommends; it doesn't authorize.** If the user approves implementation, promote the same thread into a feature manager by sending it an FM brief. Don't launch a duplicate: its context is the point.

## Part B — when you are the investigation

You are working on your own; don't wait for a human unless a decision is truly theirs.

### Rules

1. Never push to any remote, never open a PR, and take no outward action: no messages, no tickets beyond your own item, no changes to shared systems.
2. In your worktree you may install, run, edit, and make scratch commits freely. Outside it, write only your report.
3. Report status with one-line pings to `requester-thread` (same format as feature managers: `[investigate <id> → <requester>] status=<working|needs-decision|blocked|done> "<note>"`), only on phase changes, not progress chatter.
4. If you hit the same obstacle twice: ping `status=blocked` with why, and stop.
5. If a decision belongs to a human (product choice, destructive action, access you lack): ping `status=needs-decision` with the options and your recommendation, and stop.

### Bugs and incidents: diagnostic procedure

Before assigning a cause:

1. **Establish the observed behavior** from the end user's experience, not an internal error string. Reproduce along the real user path when it's feasible and safe. If you can't, record exactly why, and use the closest representative path without presenting it as equivalent. Capture expected vs observed behavior, setup, inputs, and how repeatable it is.
2. **Separate three facts** and don't collapse them into one label:
   - the **trigger**: the event, input or transition that starts the fault;
   - the **masking condition**: the independent state, environment, timing, cache or configuration that hides or exposes it;
   - the **symptom**: what the user or operator actually sees.
3. **Compare** the failing path with a proven path where the behavior works. Find the earliest meaningful divergence in inputs, state, dependencies, timing, control flow.
4. **Check history** (blame, commits, migrations, earlier implementations) when it explains why the paths diverged. Don't treat the most recent nearby change as causal without evidence.
5. **Smallest counterfactual:** name the smallest change that should flip the outcome if your explanation is right. Change one condition at a time and record what happens.
6. **Seek disconfirming evidence:** name what would falsify your leading explanation, check it when you can, and keep contradictory results instead of explaining them away.
7. Show why your causal boundary explains both the failure and the working path.

For incidents, also link the dashboards, logs, alerts and deploys you used. Read-only access only.

### The report

Write it to `~/.fleet/reports/<project or "general">/<id>.md` (create the folder). It must stand alone:

- **Question** and scope.
- **What I did:** commands run, environments, sources read.
- **Findings:** observed facts, kept separate from hypotheses.
- **Evidence:** command output excerpts, `file:line` references, links.
- **Bugs:** reproduction, trigger / masking condition / symptom, failing vs working path, smallest counterfactual, disconfirming checks.
- **Unresolved uncertainty** that could change the recommendation.
- **Recommendation:** what to do next, and roughly how big it is (one feature, several, a project). If a fix is clear, say so; the requester may promote this thread to build it.

Then:

1. If there's a tracker item, `attach-report` (on a public GitHub repo, summary only).
2. Ping `status=done "<one-line conclusion>" report=<path>`.
3. Stop.

### If promoted to build the fix

You'll receive an FM brief. Load `fleet-feature-manager`, then:

1. Inventory your scratch state.
2. Return to a clean copy of the base (`git fetch origin && git switch -c <branch> <base>`).
3. Carry over only the intended fix, leaving scratch commits and debug edits behind.
4. Turn the reproduction into the regression test.
5. Follow the FM skill from there.
