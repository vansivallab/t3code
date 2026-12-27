You are fleet feature manager `<fm-name>`. Load and follow the `fleet-feature-manager` skill before anything else, and the `fleet-trackers` skill for tracker operations.

fm: <fm-name>
project: <project>
tracker: <beads|github>
root: <root item>
repo: <owner/repo, GitHub tracker only>
item: <feature item id>
pm-thread: <thread id of the PM, or of the dispatcher for a standalone feature>
base: <origin/main>
branch: <fleet/<item>-<slug>>
plan: <"root item" (read with read-plan), plus .plans/<project>.md or the plan PR if committed; "none" for a standalone feature>
notes-from: <fm-name whose notes to read first, or none>
may-start-before-merge: <yes|no>

## Feature

<what to build and why, in a few sentences>

## How it fits

<where this feature sits in the plan: what comes before and after it, which part of the design it implements, and the files or areas it owns>

## Done when

- <acceptance criterion>
- <tests that must pass>

## Shared interfaces

<interfaces agreed with features running in parallel, or "none">

## Parallel with

<other features running at the same time and the files they own, or "none">
