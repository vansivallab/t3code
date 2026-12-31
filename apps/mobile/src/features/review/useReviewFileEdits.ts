import {
  forgetDiffEditFile,
  moveDiffEditStep,
  nextDiffEditStep,
  stepDiffEditOnDisk,
  type DiffEditStep,
} from "@t3tools/client-runtime/diff-edit-timeline";
import { resolveDiffPathForWorkspace } from "@t3tools/client-runtime/diff-workspace-path";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProjectWriteFileError } from "@t3tools/contracts/project";
import type { ReviewDiffPreviewSource } from "@t3tools/contracts/review";
import { fileContentRevision } from "@t3tools/shared/fileContentRevision";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react-native";
import { useRef } from "react";

import * as Dialog from "../../components/ui/Dialog";
import { projectEnvironment } from "../../state/projects";
import { reviewEnvironment } from "../../state/review";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  loadReviewEditTimeline,
  noteReviewFileWritten,
  readReviewEditTimeline,
  writeReviewEditTimeline,
} from "./reviewEditTimeline";

/** A diff whose new side is the working tree, so saving a file changes what it shows. */
export interface ReviewEditTarget {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly sourceKind: "working-tree" | "branch-range";
  readonly baseRef: ReviewDiffPreviewSource["baseRef"];
  readonly headRef: ReviewDiffPreviewSource["headRef"];
  /** Diff paths name files from here; a save names them from `cwd`, which can sit below it. */
  readonly repositoryRoot?: string | undefined;
  readonly scope: string;
}

const isProjectWriteFileError = Schema.is(ProjectWriteFileError);

export type ReviewFileWriteOutcome = "saved" | "changed" | "failed";

export function writeOutcome(result: AtomCommandResult<unknown, unknown>): ReviewFileWriteOutcome {
  if (result._tag === "Success") return "saved";
  const error = squashAtomCommandFailure(result);
  return isProjectWriteFileError(error) && error.failure === "changed_on_disk"
    ? "changed"
    : "failed";
}

/** Reads and writes a diff's working-tree files, and steps their shared undo history. */
export function useReviewFileEdits(target: ReviewEditTarget | null) {
  const gt = useGT();
  const readContents = useAtomCommand(reviewEnvironment.diffFileContents, {
    reportFailure: false,
  });
  const writeFile = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  const stepping = useRef(false);

  /** The file as it is now; null when it is gone or unreadable, undefined when unsure. */
  const readText = async (path: string): Promise<string | null | undefined> => {
    if (target === null) return undefined;
    const result = await readContents({
      environmentId: target.environmentId,
      input: {
        cwd: target.cwd,
        sourceKind: target.sourceKind,
        // Only the file as it is now matters; "new" reads it without needing it in the base.
        changeType: "new",
        baseRef: target.baseRef,
        headRef: target.headRef,
        oldPath: path,
        newPath: path,
      },
    });
    if (result._tag === "Success") return result.value.newContents;
    return isAtomCommandInterrupted(result) ? undefined : null;
  };

  /** Writes only over `current`, so a change made on disk meanwhile is refused, not lost. */
  const writeText = async (
    path: string,
    contents: string,
    current: string,
  ): Promise<ReviewFileWriteOutcome> => {
    if (target === null) return "failed";
    const relativePath = resolveDiffPathForWorkspace({
      filePath: path,
      workspaceRoot: target.cwd,
      repositoryRoot: target.repositoryRoot,
    });
    if (relativePath === null) return "failed";
    const outcome = writeOutcome(
      await writeFile({
        environmentId: target.environmentId,
        input: {
          cwd: target.cwd,
          relativePath,
          contents,
          ifRevisions: [fileContentRevision(current)],
        },
      }),
    );
    if (outcome === "saved") noteReviewFileWritten();
    return outcome;
  };

  const forgetChangedFile = (step: DiffEditStep) => {
    if (target === null) return;
    // The file changed since this step, so replaying it would overwrite that change.
    writeReviewEditTimeline(
      target.scope,
      forgetDiffEditFile(readReviewEditTimeline(target.scope), step.fileKey),
    );
    Dialog.alert(
      gt`${{ path: step.filePath }} changed since your edit, so it can't be undone here.`,
    );
  };

  const moveStep = (direction: "undo" | "redo", step: DiffEditStep) => {
    if (target === null) return;
    writeReviewEditTimeline(
      target.scope,
      moveDiffEditStep(readReviewEditTimeline(target.scope), direction, step),
    );
  };

  /**
   * Steps the history one step. A step in the file `open` names goes to `applyOpen`; any other
   * file is stepped on disk. Resolves true when a file on disk changed.
   */
  const step = async (
    direction: "undo" | "redo",
    open?: {
      readonly fileKey: string;
      readonly apply: (change: { step: DiffEditStep; expected: string; target: string }) => void;
    },
  ): Promise<boolean> => {
    if (target === null || stepping.current) return false;
    stepping.current = true;
    const run = async () => {
      await loadReviewEditTimeline(target.scope);
      const next = nextDiffEditStep(readReviewEditTimeline(target.scope), direction);
      if (next === null) return false;
      if (open !== undefined && next.step.fileKey === open.fileKey) {
        open.apply(next);
        return false;
      }
      const outcome = await stepDiffEditOnDisk({
        ...next,
        read: (change) => readText(change.filePath),
        write: async (change, contents, current) =>
          (await writeText(change.filePath, contents, current)) === "saved",
      });
      if (outcome === "changed") forgetChangedFile(next.step);
      if (outcome !== "applied") return false;
      moveStep(direction, next.step);
      return true;
    };
    return run().finally(() => {
      stepping.current = false;
    });
  };

  return { readText, writeText, step, moveStep, forgetChangedFile };
}
