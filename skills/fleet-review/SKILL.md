---
name: fleet-review
description: Review a code change for bugs using OpenAI Codex's open-source review rubric — find the diff through T3 Code or git/gh, flag only discrete bugs the author would fix, tag each [P0]–[P3], and end with an overall-correctness verdict. Use for "review my changes", "review this PR/branch", a fleet feature manager's pre-PR review, or a brief that asks for a fleet review.
---

# Fleet review

Find the bugs in a change before it lands. What counts as a finding, how to word it and how to prioritize it come from OpenAI Codex's review rubric, copied into [references/codex-rubric.md](references/codex-rubric.md) with only its Markdown formatting normalized (openai/codex `codex-rs/prompts/templates/review/rubric.md` at `81de4f25`, Apache-2.0; see [LICENSE-codex](LICENSE-codex)). This file adds how to find the diff and where to report. Where it differs from the rubric's output section, this file wins; the rubric itself defers to more specific guidelines.

**Read the rubric in full before you start.**

Reviewing is read-only: don't edit, commit, switch branches or stash in the checkout you're reviewing. Report findings; the author fixes them.

## 1. Pick the target

- **A PR** (URL or number): review that PR against its base branch.
- **A branch**: review it against the default branch.
- **Nothing named**: review this checkout's changes against the default branch, meaning commits on the branch plus uncommitted and untracked files.

The default branch is `git symbolic-ref --short refs/remotes/origin/HEAD` (e.g. `origin/main`). Run `git fetch origin` first so the base is current.

## 2. Get the diff

### In T3 Code

- **Which checkout:** `t3_worktree_status` reports this thread's worktree path, branch and project root, so you diff the right checkout. T3 has no tool for an unpushed local diff; use git for that (below).
- **A PR:** `pull_request_read` with `include: ["body", "diff", "threads"]` (`number` defaults to this branch's PR).
  - `diff.files` is a `git diff --numstat`; read it first to size the review.
  - A large patch comes back as `diff.patchFile`, a file path to read, and further pages come through `nextCursor`; follow them all.
  - If `diff.truncated` is true, the host left content out, so get the full diff with git.
  - `threads` lists what reviewers already raised; don't repeat it.

If these tools aren't available (you're outside T3, or the project has no forge connected), use git and gh.

### With git: local changes

```sh
git fetch origin
BASE=$(git merge-base origin/<default> HEAD)
git diff --stat "$BASE"                     # size it first
git diff "$BASE"                            # committed and uncommitted tracked changes
git ls-files --others --exclude-standard    # untracked files: read each one in full
```

### With gh: a PR that isn't checked out here

```sh
gh pr view <pr> --json number,title,body,baseRefName,headRefName,headRefOid,files
gh pr diff <pr>
git fetch origin pull/<n>/head              # then `git show FETCH_HEAD:<path>` for whole files
```

`pull/<n>/head` is GitHub-specific; on another forge, use its CLI.

## 3. Read the context

- **Intent:** the PR body, plus the brief, tracker item or design note if you were given one. A change that matches its stated intent is not a bug (rubric rule 8).
- **Repository rules:** the instruction files that apply to each changed path, root and nested: `AGENTS.override.md`, `AGENTS.md`, `CLAUDE.md`, and the docs they point to for that area. These feed the rubric's rule attribution.
- **Whole files, not just hunks:** read enough around each hunk to know what calls it and what it calls. To claim a change breaks something elsewhere, find and read that code (rubric rule 7).

## 4. Review

Go file by file through the whole diff, applying the rubric. For each candidate finding:

1. Confirm it is in changed lines; pre-existing bugs aren't flagged.
2. Confirm it with a concrete input or state that goes wrong. Drop it if you can't.
3. Pick the shortest line range (line numbers in the new file), the priority and a confidence.
4. Merge duplicates.

Don't stop at the first finding. No findings is a valid result.

For a large diff you may split files among subagents. Give each one the rubric path, the base, the files and the intent, then merge and deduplicate their results.

## 5. Report

Unless the caller asked for something else:

**To a person in chat**, list findings most severe first, then the verdict:

```
### [P1] <title>
`path/to/file.ts:42-45` · confidence 0.8
<one paragraph: why it's a bug, when it happens, and the rule citation if any>

**Verdict: patch is correct | patch is incorrect** (confidence 0.x). <1–3 sentences why.>
```

If your harness has a tool for reporting review findings, use it instead.

**To an agent that asked for the review** (you were briefed as a review subagent), return exactly the rubric's JSON output, so the caller can parse it.

**On the PR, only when asked to post:**

- **T3:** `pull_request_review` with `verdict: "comment"` and the verdict as `body`. Add one entry in `comments` per finding: `path` (repo-relative), `line` (end), `startLine` (start, if more than one line), and `body` (`[P1] <title>` then the paragraph). Up to 50 comments. Never `approve` or `request-changes` unless the user asked you to.
- **gh:** `gh api repos/<owner>/<repo>/pulls/<n>/reviews --input review.json`, where `review.json` is:

  ```json
  {
    "commit_id": "<headRefOid>",
    "event": "COMMENT",
    "body": "<verdict>",
    "comments": [
      { "path": "src/a.ts", "start_line": 40, "line": 45, "side": "RIGHT", "body": "[P1] …" }
    ]
  }
  ```

  Leave out `start_line` for a single line. Every line must be in the PR's diff, or GitHub rejects the whole review.

Comments on a public repo are public; post only when asked.
