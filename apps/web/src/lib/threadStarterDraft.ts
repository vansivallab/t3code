import {
  threadStarterCandidates,
  threadStarterDefaults,
  type ThreadStarterCandidate,
  type ThreadStarterOption,
} from "@t3tools/client-runtime/thread-starters";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";

import type { DraftThreadStarter } from "../composerDraftStore";
import type { NewThreadHandler } from "../hooks/useHandleNewThread";
import { readThreadShells } from "../state/entities";

/** The threads on `environmentId` a starter's `thread` fields can pick from. */
export function readThreadStarterCandidates(
  environmentId: EnvironmentId,
): ReadonlyArray<ThreadStarterCandidate> {
  return threadStarterCandidates(
    readThreadShells().filter((thread) => thread.environmentId === environmentId),
  );
}

/** Opens the project's draft for a starter, in the workspace the starter asks for. */
export function openThreadStarterDraft(
  handleNewThread: NewThreadHandler,
  projectRef: ScopedProjectRef,
  option: ThreadStarterOption,
) {
  const starter: DraftThreadStarter = {
    skillName: option.skillName,
    starter: option.starter,
    values: threadStarterDefaults(
      option.starter,
      readThreadStarterCandidates(projectRef.environmentId),
      projectRef.projectId,
    ),
  };
  return handleNewThread(projectRef, {
    starter,
    envMode: option.starter.workspace === "worktree" ? "worktree" : "local",
  });
}
