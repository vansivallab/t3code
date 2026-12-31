# Fleet: dispatcher, project managers and feature managers

Fleet is a set of agent skills that organize work across T3 Code threads:

- A **dispatcher** thread takes your requests and routes each one: answer it, investigate, build a single feature, or start a project.
- A **project manager** thread per project reviews the request, proposes an implementation with options, revises it with you, and hands approved features to feature managers. It tracks the roadmap in [Beads](https://github.com/gastownhall/beads) (default) or GitHub Issues.
- **Feature manager** threads, each in its own worktree, build one feature at a time: design, implement with tests and a QA plan, verify (including a bug review with `fleet-review`, which uses Codex's open-source review rubric), then open and watch the PR. They're reused for the next feature so their context carries over.

Every level is an ordinary thread you can open and talk to from any device, including the mobile app.

With Thread groups on, each project manager heads its own group in the sidebar: fold it to see the project at a glance, or unfold it to see its feature managers, what each is building, and their pull requests.

## Install the skills

The skills live in [`skills/`](https://github.com/vansivallab/t3code/tree/main/skills) as `fleet-*` folders. Link them into each agent's skills folder from your checkout:

```sh
for dir in skills/fleet-*; do
  ln -s "$PWD/$dir" ~/.claude/skills/   # Claude
  ln -s "$PWD/$dir" ~/.agents/skills/   # Codex and other agents
done
```

Linking (rather than copying) picks up updates whenever you pull. Beads tracking needs `bd`: the dispatcher offers to install it on its first run (`brew install beads`), and `scripts/fork/build-mac-app.sh --install` installs it alongside T3 Code (Vansi).

## Start

1. Create a thread with no project and send: `You are the fleet dispatcher. Load the fleet-dispatcher skill.` Pin it. It sets up `~/.fleet/` on its first run.
2. Ask it for work. For a multi-step project it launches a project manager, which asks which tracker to use and walks you through the plan before any code is written.
   You can also start a project manager, feature manager or investigation yourself from **New thread**: its menu lists them once the skills are installed, with a few fields above the composer. A feature manager that reports to a project manager sends your request to that project manager, which adds it to the plan.
3. Turn on **Settings → Labs → Thread groups** to keep each project's threads together, and T3 Connect push to get notified on mobile when a decision needs you.

The design and its reasoning are in [`.plans/agent-hierarchy.md`](https://github.com/vansivallab/t3code/blob/main/.plans/agent-hierarchy.md).
