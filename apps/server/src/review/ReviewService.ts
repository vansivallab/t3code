import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import type {
  ReviewBranchCommitsInput,
  ReviewBranchCommitsResult,
  ReviewDiffFileContentsInput,
  ReviewDiffFileContentsResult,
  ReviewDiffPreviewError,
  ReviewDiffPreviewInput,
  ReviewDiffPreviewResult,
  ReviewDiscardFileChangesInput,
} from "@t3tools/contracts/review";
import { GitCommandError } from "@t3tools/contracts/git";
import { VcsRepositoryDetectionError, VcsUnsupportedOperationError } from "@t3tools/contracts/vcs";

import * as ServerConfig from "../config.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as VcsDriverRegistry from "../vcs/VcsDriverRegistry.ts";
import * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";

const WORKSPACE_BOUND_SUBJECTS = {
  "ReviewService.getBranchCommits": "commit list",
  "ReviewService.getDiffPreview": "diff preview",
  "ReviewService.getDiffFileContents": "diff file contents",
  "ReviewService.discardFileChanges": "discard",
} as const;

export class ReviewService extends Context.Service<
  ReviewService,
  {
    readonly getBranchCommits: (
      input: ReviewBranchCommitsInput,
    ) => Effect.Effect<ReviewBranchCommitsResult, ReviewDiffPreviewError>;
    readonly getDiffPreview: (
      input: ReviewDiffPreviewInput,
    ) => Effect.Effect<ReviewDiffPreviewResult, ReviewDiffPreviewError>;
    readonly getDiffFileContents: (
      input: ReviewDiffFileContentsInput,
    ) => Effect.Effect<ReviewDiffFileContentsResult, ReviewDiffPreviewError>;
    readonly discardFileChanges: (
      input: ReviewDiscardFileChangesInput,
    ) => Effect.Effect<void, ReviewDiffPreviewError>;
  }
>()("t3/review/ReviewService") {}

/** @public */
export const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const vcsRegistry = yield* VcsDriverRegistry.VcsDriverRegistry;
  const git = yield* GitVcsDriver.GitVcsDriver;
  const knownWorkspaces = yield* KnownWorkspaces.KnownWorkspaces;

  const canonicalizePath = (value: string) => {
    const resolvedPath = path.resolve(value);
    return fileSystem.realPath(resolvedPath).pipe(
      Effect.catchTags({
        PlatformError: (cause) =>
          cause.reason._tag === "NotFound"
            ? Effect.succeed(resolvedPath)
            : Effect.fail(
                new VcsRepositoryDetectionError({
                  operation: "ReviewService.assertWorkspaceBoundCwd.canonicalizePath",
                  cwd: resolvedPath,
                  detail: "Failed to resolve a path while validating the review workspace.",
                  cause,
                }),
              ),
      }),
    );
  };

  const assertWorkspaceBoundCwd = Effect.fn("ReviewService.assertWorkspaceBoundCwd")(function* (
    operation: keyof typeof WORKSPACE_BOUND_SUBJECTS,
    cwd: string,
  ) {
    const [candidate, workspaceRoot] = yield* Effect.all([
      canonicalizePath(cwd),
      canonicalizePath(config.cwd),
    ]);
    if (
      KnownWorkspaces.isWithinRoot(path, candidate, workspaceRoot) ||
      (yield* knownWorkspaces.contains(candidate))
    ) {
      return;
    }

    return yield* new VcsRepositoryDetectionError({
      operation,
      cwd,
      detail: `Review ${WORKSPACE_BOUND_SUBJECTS[operation]} cwd must stay within the configured workspace root.`,
    });
  });

  const getBranchCommits: ReviewService["Service"]["getBranchCommits"] = Effect.fn(
    "ReviewService.getBranchCommits",
  )(function* (input) {
    yield* assertWorkspaceBoundCwd("ReviewService.getBranchCommits", input.cwd);

    const handle = yield* vcsRegistry.detect({ cwd: input.cwd, requestedKind: "auto" });
    if (!handle) return { commits: [], truncated: false };
    if (handle.kind !== "git") {
      return yield* new VcsUnsupportedOperationError({
        operation: "ReviewService.getBranchCommits",
        kind: handle.kind,
        detail: "Review commit lists require a Git repository.",
      });
    }
    return yield* git.getReviewBranchCommits(input);
  });

  const getDiffPreview: ReviewService["Service"]["getDiffPreview"] = Effect.fn(
    "ReviewService.getDiffPreview",
  )(function* (input) {
    yield* assertWorkspaceBoundCwd("ReviewService.getDiffPreview", input.cwd);

    const handle = yield* vcsRegistry.detect({ cwd: input.cwd, requestedKind: "auto" });
    if (!handle) {
      return {
        cwd: input.cwd,
        generatedAt: yield* DateTime.now,
        sources: [],
      };
    }

    return yield* git.getReviewDiffPreview(input);
  });

  const getDiffFileContents: ReviewService["Service"]["getDiffFileContents"] = Effect.fn(
    "ReviewService.getDiffFileContents",
  )(function* (input) {
    yield* assertWorkspaceBoundCwd("ReviewService.getDiffFileContents", input.cwd);

    const handle = yield* vcsRegistry.detect({ cwd: input.cwd, requestedKind: "auto" });
    if (handle?.kind !== "git") {
      return yield* new VcsUnsupportedOperationError({
        operation: "ReviewService.getDiffFileContents",
        kind: handle?.kind ?? "unknown",
        detail: "Unchanged diff expansion currently requires a Git repository.",
      });
    }

    return yield* git.getReviewDiffFileContents(input);
  });

  const discardFileChanges: ReviewService["Service"]["discardFileChanges"] = Effect.fn(
    "ReviewService.discardFileChanges",
  )(function* (input) {
    yield* assertWorkspaceBoundCwd("ReviewService.discardFileChanges", input.cwd);

    const handle = yield* vcsRegistry.detect({ cwd: input.cwd, requestedKind: "auto" });
    if (handle?.kind !== "git") {
      return yield* new VcsUnsupportedOperationError({
        operation: "ReviewService.discardFileChanges",
        kind: handle?.kind ?? "unknown",
        detail: "Discarding file changes requires a Git repository.",
      });
    }

    const source = input.sourceKind === "working-tree" ? "HEAD" : input.mergeBase;
    const run = (step: string, args: ReadonlyArray<string>) =>
      git.execute({
        operation: `ReviewService.discardFileChanges.${step}`,
        cwd: input.cwd,
        args,
        allowNonZeroExit: step === "tree" || step === "exists",
      });
    // Resolve the tree before touching anything: a missing merge base must not read as
    // "the file did not exist there" and send a real file down the delete path.
    const resolved = yield* run("tree", ["rev-parse", "--verify", "--quiet", `${source}^{tree}`]);
    let sourceTree: string | null = resolved.stdout.trim();
    if (resolved.exitCode !== 0) {
      if (input.sourceKind !== "working-tree") {
        return yield* new GitCommandError({
          operation: "ReviewService.discardFileChanges.tree",
          command: "git rev-parse",
          cwd: input.cwd,
          exitCode: resolved.exitCode,
          detail: "The branch's merge base is not available in this repository.",
        });
      }
      // HEAD has no tree only before the first commit, where every file is new.
      sourceTree = null;
    }
    // A rename puts back the old path and removes the new one.
    const paths = input.previousPath === null ? [input.path] : [input.previousPath, input.path];
    for (const filePath of new Set(paths)) {
      // Literal so a path like `*.ts` names one file rather than a glob.
      const pathspec = `:(top,literal)${filePath}`;
      const existed =
        sourceTree !== null &&
        (yield* run("exists", ["cat-file", "-e", `${sourceTree}:${filePath}`])).exitCode === 0;
      if (existed) {
        yield* run("restore", [
          "restore",
          `--source=${source}`,
          "--staged",
          "--worktree",
          "--",
          pathspec,
        ]);
      } else {
        // -f: a staged new file edited again matches neither HEAD nor the worktree.
        yield* run("untrack", ["rm", "--cached", "-f", "--ignore-unmatch", "-q", "--", pathspec]);
        // -x: once untracked, a file matching .gitignore would otherwise be skipped.
        yield* run("remove", ["clean", "-f", "-x", "-q", "--", pathspec]);
      }
    }
  });

  return ReviewService.of({
    getBranchCommits,
    getDiffPreview,
    getDiffFileContents,
    discardFileChanges,
  });
});

export const layer = Layer.effect(ReviewService, make);
