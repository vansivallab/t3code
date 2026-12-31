import { useAtomValue } from "@effect/atom-react";
import {
  type DiffEditStep,
  DiffEditTimeline,
  EMPTY_DIFF_EDIT_TIMELINE,
  forgetDiffEditFile,
  moveDiffEditStep,
  nextDiffEditStep,
  stepDiffEditOnDisk,
} from "@t3tools/client-runtime/diff-edit-timeline";
import { resolveDiffPathForWorkspace } from "@t3tools/client-runtime/diff-workspace-path";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProjectWriteFileError } from "@t3tools/contracts/project";
import type { ReviewDiffChangeType, ReviewDiffPreviewSource } from "@t3tools/contracts/review";
import { fileContentRevision } from "@t3tools/shared/fileContentRevision";
import * as Hex from "effect/encoding/Hex";
import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";
import { msg } from "gt-i18n";
import { useEffect } from "react";

import { m } from "../../i18n/messages.ts";
import { t3Platform, toArrayBuffer } from "../../platform/native.ts";
import { commandError } from "../../state/forge.ts";
import { readPreferences } from "../../state/preferences.ts";
import { projectEnvironment } from "../../state/projects.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { reviewEnvironment } from "../../state/review.ts";
import { showToast } from "../../ui/uikit.ts";

/** A diff whose new side is the working tree, so its files can be edited and saved. */
export interface DiffEditTarget {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly sectionId: string;
  readonly cwd: string;
  readonly sourceKind: "working-tree" | "branch-range";
  readonly baseRef: ReviewDiffPreviewSource["baseRef"];
  readonly headRef: ReviewDiffPreviewSource["headRef"];
  /** The repository's top folder, when `cwd` may sit below it. */
  readonly rootPath?: string;
}

export interface DiffEditFile {
  readonly path: string;
  readonly previousPath: string | null;
  readonly changeType: ReviewDiffChangeType;
}

/** One undo history per thread, diff and checkout: the same path in another checkout is another file. */
export function diffEditScope(target: DiffEditTarget): string {
  return JSON.stringify([target.environmentId, target.threadId, target.sectionId, target.cwd]);
}

/** Diff paths name files from the repository's top folder; a save names them from `cwd`. */
export function workspaceFilePath(target: DiffEditTarget, path: string): string | null {
  return resolveDiffPathForWorkspace({
    filePath: path,
    workspaceRoot: target.cwd,
    repositoryRoot: target.rootPath,
  });
}

/** The file as it is on disk now; null when it can't be read, undefined when the connection dropped. */
export async function readDiffFileContents(target: DiffEditTarget, file: DiffEditFile) {
  const result = await runAtomCommand(
    appAtomRegistry,
    reviewEnvironment.diffFileContents,
    {
      environmentId: target.environmentId,
      input: {
        cwd: target.cwd,
        sourceKind: target.sourceKind,
        changeType: file.changeType,
        baseRef: target.baseRef,
        headRef: target.headRef,
        oldPath: file.previousPath ?? file.path,
        newPath: file.path,
      },
    },
    { reportFailure: false },
  );
  if (result._tag === "Success") return result.value.newContents;
  return isAtomCommandInterrupted(result) ? undefined : null;
}

const isProjectWriteFileError = Schema.is(ProjectWriteFileError);

/** Writes `contents` only while the file still holds `current`, so a change made meanwhile is kept. */
export async function writeDiffFileContents(
  target: DiffEditTarget,
  relativePath: string,
  contents: string,
  current: string,
): Promise<
  | { readonly kind: "saved" }
  | { readonly kind: "changed" }
  | { readonly kind: "failed"; readonly message: string }
> {
  const result = await runAtomCommand(
    appAtomRegistry,
    projectEnvironment.writeFile,
    {
      environmentId: target.environmentId,
      input: {
        cwd: target.cwd,
        relativePath,
        contents,
        ifRevisions: [fileContentRevision(current)],
      },
    },
    { reportFailure: false },
  );
  if (result._tag === "Success") return { kind: "saved" };
  if (!isAtomCommandInterrupted(result)) {
    const error = squashAtomCommandFailure(result);
    if (isProjectWriteFileError(error) && error.failure === "changed_on_disk") {
      return { kind: "changed" };
    }
  }
  return { kind: "failed", message: commandError(result) ?? "" };
}

/** The Git diff the review shows. A refresh reaches it only through the same input. */
export function gitDiffPreview(
  input: Pick<DiffEditTarget, "environmentId" | "cwd" | "sourceKind">,
  ignoreWhitespace: boolean,
) {
  return reviewEnvironment.diffPreview({
    environmentId: input.environmentId,
    input: {
      cwd: input.cwd,
      sourceKind: input.sourceKind,
      ...(ignoreWhitespace ? { ignoreWhitespace } : {}),
    },
  });
}

/** Refetches the diff, so its files and line counts follow what was written. */
export function refreshDiffEditPreview(target: DiffEditTarget) {
  appAtomRegistry.refresh(gitDiffPreview(target, readPreferences().diffIgnoreWhitespace));
}

// Null until the stored history is read. Kept while the app runs: an editor and the review it
// came from share it, and stepping from either must see the other's newest steps.
const timelineAtom = Atom.family((scope: string) =>
  Atom.make<DiffEditTimeline | null>(null).pipe(
    Atom.keepAlive,
    Atom.withLabel(`nitro:diff-edit-timeline:${scope}`),
  ),
);

const decodeTimeline = Schema.decodeUnknownOption(Schema.fromJsonString(DiffEditTimeline));

const timelineFile = (scope: string) =>
  `diff-edit-timelines/${Hex.encode(
    new Uint8Array(t3Platform().digest("SHA-256", toArrayBuffer(new TextEncoder().encode(scope)))),
  )}.json`;

const loading = new Set<string>();

function loadDiffEditTimeline(scope: string) {
  if (loading.has(scope) || appAtomRegistry.get(timelineAtom(scope)) !== null) return;
  loading.add(scope);
  void t3Platform()
    .readCacheFile(timelineFile(scope))
    .catch(() => undefined)
    .then((raw) => {
      loading.delete(scope);
      // An edit made while this read was out already started a newer history.
      if (appAtomRegistry.get(timelineAtom(scope)) !== null) return;
      const stored = raw === undefined ? undefined : decodeTimeline(raw);
      appAtomRegistry.set(
        timelineAtom(scope),
        stored?._tag === "Some" ? stored.value : EMPTY_DIFF_EDIT_TIMELINE,
      );
    });
}

export function readDiffEditTimeline(scope: string): DiffEditTimeline {
  return appAtomRegistry.get(timelineAtom(scope)) ?? EMPTY_DIFF_EDIT_TIMELINE;
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Typing extends a step on every key; the file is written once it pauses. */
export function writeDiffEditTimeline(scope: string, value: DiffEditTimeline) {
  appAtomRegistry.set(timelineAtom(scope), value);
  clearTimeout(saveTimers.get(scope));
  saveTimers.set(
    scope,
    setTimeout(() => {
      saveTimers.delete(scope);
      const path = timelineFile(scope);
      const empty = value.undo.length === 0 && value.redo.length === 0;
      void (
        empty
          ? t3Platform().removeCacheFiles(path)
          : t3Platform().writeCacheFile(path, JSON.stringify(value))
      ).catch(() => undefined);
    }, 300),
  );
}

/** Whether Undo and Redo have a step, reading the stored history once. */
export function useDiffEditHistory(scope: string | null) {
  useEffect(() => {
    if (scope !== null) loadDiffEditTimeline(scope);
  }, [scope]);
  const flags = useAtomValue(timelineAtom(scope ?? ""), (timeline) =>
    timeline === null ? 0 : (timeline.undo.length > 0 ? 1 : 0) | (timeline.redo.length > 0 ? 2 : 0),
  );
  return {
    canUndo: scope !== null && (flags & 1) !== 0,
    canRedo: scope !== null && (flags & 2) !== 0,
  };
}

/** The file open in the editor; Undo and Redo change its text there instead of on disk. */
interface OpenDiffEditor {
  readonly scope: string;
  readonly fileKey: string;
  readonly text: () => string;
  readonly replace: (text: string) => void;
}

let openEditor: OpenDiffEditor | null = null;

export function registerOpenDiffEditor(editor: OpenDiffEditor): () => void {
  openEditor = editor;
  return () => {
    if (openEditor === editor) openEditor = null;
  };
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

function forgetChangedFile(scope: string, step: DiffEditStep) {
  // The file changed since this step, so replaying it would overwrite that change.
  writeDiffEditTimeline(scope, forgetDiffEditFile(readDiffEditTimeline(scope), step.fileKey));
  clearTimeout(toastTimer);
  const hide = showToast({
    message: m(
      msg`${{ path: step.filePath }} changed since your edit, so it can't be undone here.`,
    ),
    actionTitle: "",
    onAction: () => {},
    onDismiss: () => clearTimeout(toastTimer),
  });
  toastTimer = setTimeout(hide, 4_000);
}

const stepping = new Set<string>();

/**
 * Applies the newest Undo or Redo step across the diff's files: in the editor when its file is
 * open there, else on disk while the file still holds the step's text. False when there is none.
 */
export function stepDiffEdit(target: DiffEditTarget, direction: "undo" | "redo"): boolean {
  const scope = diffEditScope(target);
  const next = nextDiffEditStep(readDiffEditTimeline(scope), direction);
  if (next === null) return false;
  const { step, expected } = next;
  const editor =
    openEditor?.scope === scope && openEditor.fileKey === step.fileKey ? openEditor : null;
  if (editor !== null) {
    if (editor.text() !== expected) {
      forgetChangedFile(scope, step);
      return true;
    }
    editor.replace(next.target);
    writeDiffEditTimeline(scope, moveDiffEditStep(readDiffEditTimeline(scope), direction, step));
    return true;
  }
  // One step at a time: a second press while this write is out would pick the same step.
  if (stepping.has(scope)) return true;
  stepping.add(scope);
  void stepOnDisk(target, scope, direction, next).finally(() => stepping.delete(scope));
  return true;
}

async function stepOnDisk(
  target: DiffEditTarget,
  scope: string,
  direction: "undo" | "redo",
  change: NonNullable<ReturnType<typeof nextDiffEditStep>>,
) {
  const relativePath = workspaceFilePath(target, change.step.filePath);
  const outcome =
    relativePath === null
      ? "changed"
      : await stepDiffEditOnDisk({
          ...change,
          // Only the file as it is now matters; "new" reads it without needing it in the base.
          read: (step) =>
            readDiffFileContents(target, {
              path: step.filePath,
              previousPath: null,
              changeType: "new",
            }),
          write: async (_, contents, current) =>
            (await writeDiffFileContents(target, relativePath, contents, current)).kind === "saved",
        });
  if (outcome === "changed") forgetChangedFile(scope, change.step);
  if (outcome !== "applied") return;
  writeDiffEditTimeline(
    scope,
    moveDiffEditStep(readDiffEditTimeline(scope), direction, change.step),
  );
  refreshDiffEditPreview(target);
}
