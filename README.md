> [!IMPORTANT]
> **This is a private, downstream fork of [pingdotgg/t3code](https://github.com/pingdotgg/t3code).** It carries customizations that will not go upstream. Read [Managing this fork](#managing-this-fork) before starting a branch.

## Managing this fork

### Remotes and branches

| Ref                   | Role                                                                   |
| --------------------- | ---------------------------------------------------------------------- |
| `upstream/main`       | The original T3 Code. Read-only reference; never commit or push to it. |
| `origin/main`         | **Our product.** Every customization lands here, through a branch.     |
| `<area>/<short-name>` | One branch per change, cut from our `main` and merged back into it.    |

One-time setup in a fresh clone:

```sh
git remote add upstream https://github.com/pingdotgg/t3code.git
gh repo set-default vansivallab/t3code   # otherwise `gh pr create` may target the original project
git config rerere.enabled true           # remember conflict resolutions across upstream syncs
```

### Making a change

```sh
git switch main && git pull
git switch -c <area>/<short-name>        # e.g. brand/cascade-mark
# ...commit...
vp run check:changed
git push -u origin <area>/<short-name>
gh pr create --base main                 # PR into vansivallab/t3code, never pingdotgg/t3code
```

Merge the PR into our `main`. Never commit directly to `main`, and never open PRs or issues against the original repo from this fork.

### Pulling in upstream changes

Sync at least weekly; small, frequent merges keep conflicts manageable.

```sh
git switch main && git pull
git fetch upstream
git merge upstream/main                  # merge, never rebase: main is shared and long-lived
scripts/fork/use-github-runners.sh       # every time; commit ci.yml if it changed
vp i && vp run check:changed             # fix anything upstream changed underneath us
git push origin main
```

A large sync goes through a branch and a PR so it can be reviewed. Land that PR with a fast-forward push (`git push origin <branch>:main`), never GitHub's merge button: this repo only allows squash merges, which drop the upstream history, so the next sync would replay every upstream commit as a conflict.

Then bring open branches up to date with `git merge main` (or `git rebase main` if the branch is yours alone and unpushed).

Upstream's CI jobs ask for paid runners this fork doesn't have, and GitHub rarely has a macOS machine free for us. A new one merges without a conflict, then waits forever and `Check` never finishes, so the script points them all at GitHub-hosted Ubuntu runners. If `.github/workflows/ci.yml` conflicts, take upstream's version (`git checkout --theirs .github/workflows/ci.yml`), run the script, and reapply our other edits: in **Mobile Native Static Analysis**, the step that starts installing the tools adds `/home/linuxbrew/.linuxbrew/bin` to `GITHUB_PATH` and calls `brew` by that path; raised time limits (none so far). If the script stops on a runner it doesn't know, add its GitHub-hosted equivalent to the script.

After each sync, turn off any workflow that arrived with it. `ci.yml` is the only repository workflow we run; the other 30 are disabled in the repository settings, not in their files, so they never conflict.

```sh
gh workflow list                         # active workflows: expect only CI (and Copilot's review)
gh workflow disable <file>.yml           # turn off a new arrival
gh workflow enable <file>.yml            # turn one back on; most need upstream's runners or secrets
```

### Keeping conflicts small

- Put new features in **new files or folders**, wired in with small hooks, rather than rewriting upstream files.
- Prefer settings, config, or feature flags over changing upstream logic.
- When an upstream file must change, keep the edit small and local. Don't reformat or move upstream code.
- Record every upstream file a customization touches in the table below, so the next sync knows where to look.

| Customization                                | Branch                                      | Upstream files touched                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cascade logo                                 | `brand/cascade-mark`                        | Icon sources and exports in `assets/`, `T3Mark` (web, mobile), brand lockups, native nav bars, widgets, Android drawables, DMG backgrounds, marketing nav, docs logo. Upstream's Wrapped slides still draw the old "T3" glyph (`t3WordmarkPath.ts`, `client-runtime/state/wrapped.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Build namespace                              | `fork/vansi-mac-app`                        | `T3CODE_DESKTOP_NAMESPACE`: new `packages/shared/src/desktopNamespace.ts` and `apps/desktop/src/app/DesktopBuildNamespace.ts`; edits to `apps/desktop/vite.config.ts`, `main.ts`, `DesktopEnvironment.ts`, `DesktopStatePaths.ts`, `DesktopUserData.ts`, `DesktopEarlyElectronStartup.ts`, `DesktopPreReadyPlatform.ts`, `DesktopClerk.ts`, `packages/contracts/src/ipc.ts` (stage label is a string), `packages/shared/package.json`, `scripts/build-desktop-artifact.ts` (namespaced builds also skip upstream's compiled `assets/*/Assets.car`, which still holds the original icon); new `scripts/fork/build-mac-app.sh`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Fleet UI: lead groups, labels, role starters | `fleet/ui-starters-lead-groups`             | Contracts: `orchestrationV2.ts` (thread `label`/`groupLead`, `thread.label.set`, `lead` on `thread.group.set`, launch fields), `orchestrationV2ShellWire.ts`, `server.ts` (`starter` on skills), `environment.ts` (`threadLabels`), `threadMetadataMcp.ts`; new `threadTags.ts` exports and `threadStarter.ts`. Server: `Orchestrator.ts` (a thread that starts a group by launching another heads it), `ProjectionStore.ts`, `ThreadLaunchService.ts`, `ws.ts`, `ProviderRegistry.ts` (+ new `skillStarters.ts`), `spawnGroup.ts`, MCP `thread`/`orchestrator` toolkits, `ThreadMetadataMcpService.ts`, `agentContextBudget.json`. Client runtime: `models.ts`, `operations/commands.ts`, `threadGroups.ts`, `threadListLayout.ts` (+ new `threadStarters.ts`). Web: `Sidebar.tsx`, `SidebarThreadGroup.tsx`, `SidebarThreadRow.tsx`, `SidebarThreadHeader.tsx`, `CommandPalette.tsx`, `composerDraftStore.ts`, `useHandleNewThread.ts`, `DraftHeroHeadline.tsx`, `useComposerSend.ts`, `composerSend.logic.ts`. Mobile and Nitro: thread list headings and rows, new-task/new-chat drafts and outbox delivery. i18n catalogs; `docs/user/thread-sidebar.md`                                                                                                                                                                    |
| Thread groups on                             | `fork/thread-groups-default`                | `packages/contracts/src/settings.ts` (and the lifecycle test in `apps/server/src/orchestration-v2/runtimeLayer.test.ts`, which now turns groups off explicitly): `threadGroupsEnabled` decodes to `true` when unset, so **Labs → Thread groups** starts on (fleet managers group their threads with `t3_thread_group`, which is hidden while it's off)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Diff review: viewed, edit, undo, discard     | `t3/review-edited-files-with-comments`      | Web: `DiffPanel.tsx`, `diffPanelStore.ts`, `diffFileActions.ts`, `diffs/` (`AnnotatableCodeView.tsx`, `StyledDiffCodeView.tsx`, `diffHeaderClick.ts`), `files/fileSaveSessions.ts`, `ThreadDetailsPrRow(s).tsx`, `pullRequestDetail.logic.ts`, turn changes in `MessagesTimeline` and `TimelineAssistantRows.tsx`, `ChatView.tsx`, `useRightPanelActions.ts`, `useChatShortcuts.ts`. Mobile: `features/review/`, `ThreadFeed.tsx`, `PaneListItem`, `Stack.tsx`, keyboard modules, preferences. Nitro: `features/review/`, `Timeline.tsx`, `threadGit.ts`, `routes.ts`, `detailScreens.tsx`, keyboard modules, preferences. Server: `ReviewService.ts`, `GitVcsDriverCore.ts` (working tree content digest), `McpToolAccess.ts`, `McpHttpServer.ts` (+ new `toolkits/review/`), `ws.ts`, `PullRequestService.ts`, `agentContextBudget.json`. Shared: contracts `review.ts`, `rpc.ts`, `git.ts`, `pullRequest.ts`, `keybindings.ts`, `clientRpcPermissions.ts`; `t3McpToolPresentation*.ts`, `keybindings.ts`; client runtime `state/review.ts`, `revisionedQuery.ts`, `t3ToolSummary.ts`, `work-log/` (+ new `diffEditTimeline.ts`, `reviewViewedFiles.ts`, `diffWorkspacePath.ts`, `pullRequestBarStatus.ts`); PR deployments in `source-control-github` and `source-control-core`. i18n catalogs; `docs/user/source-control.md` |
| Fork docs and fleet skills                   | `fork/workflow-guide`, `t3/review-and-plan` | This section of `README.md`, the fork banner and dev-server rule in `AGENTS.md`, the Fleet link in `docs/user/README.md`; new `docs/user/fleet.md` and `skills/fleet-*`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| CI on GitHub-hosted runners                  | `fleet/t3code-5nc.1-github-runners`         | `.github/workflows/ci.yml` (`runs-on` labels, and Homebrew's path in the mobile native lint, which runs on Ubuntu instead of macOS); new `scripts/fork/use-github-runners.sh`. Android `T3KeyboardCommandsModule.kt`: split as upstream does to pass the native lint; keep our `editUndo`/`editRedo` entries when merging                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

### Daily driver: T3 Code (Vansi)

`scripts/fork/build-mac-app.sh` builds this checkout into **T3 Code (Vansi)**, an unsigned Apple silicon app. It sets the build namespace `T3CODE_DESKTOP_NAMESPACE=vansi`, which appends the namespace to everything the app owns (name, app ID `com.t3tools.t3code.vansi`, T3 home `~/.t3-vansi`, Electron data `t3code-vansi`, Keychain item `t3code-vansi Safe Storage`), so it runs at the same time as the official T3 Code (Beta) and `vp run dev` builds (T3 Code (Dev)) without sharing state. Pass `--namespace <name>` for another side-by-side build (names of official builds such as `beta`, `nightly`, `dev`, and `v2` are rejected).

| App             | Built from                          | Data                                     |
| --------------- | ----------------------------------- | ---------------------------------------- |
| T3 Code (Beta)  | Official release                    | `~/.t3/userdata`                         |
| T3 Code (Vansi) | `scripts/fork/build-mac-app.sh`     | `~/.t3-vansi/userdata`                   |
| T3 Code (Dev)   | `vp run dev` / `vp run dev:desktop` | `~/.t3/dev` or `<worktree>/.t3/userdata` |

```sh
git switch main && git pull
scripts/fork/build-mac-app.sh --import-data # optional, once, before the first install: copy your threads from the official app
scripts/fork/build-mac-app.sh --install     # build and replace /Applications/T3 Code (Vansi).app
```

Run `--install` from Terminal, not from a thread inside T3 Code (Vansi): it quits that app. `--install` also installs Beads (`bd`, via Homebrew) if it's missing, since the fleet skills use it. The build needs Vite+ and Rust (`rustup`, target `aarch64-apple-darwin`) and takes several minutes.

What unsigned builds mean:

- No in-app updates; rebuild with the script instead.
- macOS treats each build as a new app, so expect to re-allow Keychain access and re-grant permissions such as Screen Recording after updating.
- Passkey sign-in for T3 Connect needs T3's Apple signing and won't work. Local, LAN, and Tailscale connections are unaffected.
- The `t3` command on your PATH stays the official app's. The Vansi app writes its own to `~/.t3-vansi/bin/t3`.
- Both apps handle `t3code://` links, so a browser sign-in callback may open whichever app macOS picks.

### Branding

Per [TRADEMARK.md](TRADEMARK.md), any build of this fork that is published or shared outside our team must use its own name and branding and state that it is unofficial. The "T3 Code" name and T3 logos are fine for private use only.

---

<p align="center">
  <a href="https://t3.codes">
    <img src="./assets/prod/t3-black-web-icon-192x192.png" width="80" height="80" alt="T3 Code logo" />
  </a>
</p>

<h1 align="center">T3 Code</h1>

<p align="center">The open-source control plane for coding agents.</p>

<p align="center">
  <a href="https://t3.codes/download"><strong>Download</strong></a> ·
  <a href="https://apps.apple.com/us/app/t3-code-remote-claude-more/id6787819824">iOS</a> ·
  <a href="https://play.google.com/store/apps/details?id=com.t3tools.t3code">Android</a> ·
  <a href="https://app.t3.codes">Web</a> ·
  <a href="./docs/user/README.md">Docs</a> ·
  <a href="https://discord.gg/jn4EGJjrvv">Discord</a>
</p>

<p align="center">
  <a href="https://t3.codes">
    <img src="./.github/readme/hero.webp" width="100%" alt="T3 Code on desktop with a finished Claude thread, next to the phone app asking to approve a command from Codex" />
  </a>
</p>

T3 Code runs the coding agents on your machine and gives them one fast interface. Start a thread at your desk, then approve the next step from your phone.

Use your existing agent subscription or API key. T3 Code is free and open source.

## Install

### Desktop app

[Download T3 Code](https://t3.codes/download) for macOS, Windows, or Linux. See [package managers, WSL and AppImage](./docs/user/install.md#desktop-app).

### Command line

This installs the `t3` command. Run `t3` to start the server and open the web app.

```bash
curl -fsSL https://t3.codes/install.sh | sh
```

On Windows, in PowerShell:

```powershell
irm https://t3.codes/install.ps1 | iex
```

To try it once without an install, run `npx t3@latest`.

### Phone

Get the app from the [App Store](https://apps.apple.com/us/app/t3-code-remote-claude-more/id6787819824) or [Google Play](https://play.google.com/store/apps/details?id=com.t3tools.t3code). Then follow [remote access](./docs/user/remote-access.md) to connect it to your computer.

### Sign in to an agent

On the machine with your code, choose **Set up** on the Welcome page or open [Settings → Providers](./docs/user/install.md#providers). Sign in to one agent, open a folder and start a [new thread](./docs/user/thread-sidebar.md).

## Documentation

[All user guides](./docs/user/README.md#documentation-index) · [Permissions](./docs/user/permission-modes.md) · [Source control](./docs/user/source-control.md) · [Outside agents](./docs/user/outside-agents.md) · [FAQ](./docs/user/faq.md) · [Contributor docs](./docs/README.md#working-on-t3-code)

## Contributing

We have limited review capacity. Small, focused fixes are the most likely to be merged. Features need an approved discussion first.

- Read [CONTRIBUTING.md](./CONTRIBUTING.md) before you report a bug or open a pull request.
- Put feature requests in [Ideas](https://github.com/pingdotgg/t3code/discussions/categories/ideas).
- Build from source with the [development runbook](./docs/operations/00_development.md#first-checkout). The [architecture overview](./docs/internals/01_architecture.md) explains how it works.
- Get help in [Discord](https://discord.gg/jn4EGJjrvv).

## License

The source code in this repository is licensed under the [MIT License](./LICENSE).

## Trademarks and forks

The MIT license applies **only to the source code**. It does not grant any rights to T3 Tools, Inc.'s trademarks, branding, or trade dress, including the **T3 Code** name, wordmark, logos, and application icons.

If you fork, redistribute, or build on T3 Code's source code:

- **Use your own branding.** Replace the T3 Code name, wordmark, logos, and application icons in any public fork, redistributed build, website, package, or app store listing.
- **Be explicitly clear that your project is unofficial.** Do not use the T3 Code name, wordmark, logo, or branding in your own projects without making it unmistakably clear that your project is unofficial and not affiliated with or endorsed by T3 Tools, Inc.

Using our name, wordmark, logo, or branding in a way that suggests official status or affiliation is trademark infringement and unlawful. **Any project indicating or implying that it is an official version of T3 Code when it is not will be pursued to the full extent of the law.**

See [TRADEMARK.md](./TRADEMARK.md) for the full trademark and branding policy.
