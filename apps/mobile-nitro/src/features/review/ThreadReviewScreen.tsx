import {
  type FileDiffFoldChoices,
  isFileDiffCollapsed,
  withFileDiffFold,
} from "@t3tools/client-runtime/pull-request-diff-fold";
import { useAtomValue } from "@effect/atom-react";
import {
  isReviewFileViewed,
  orderReviewFilesViewedLast,
  reviewFileIdentity,
  reviewViewedFileKey,
  setReviewFileViewed,
} from "@t3tools/client-runtime/review-viewed-files";
import { executeAtomQuery, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { deriveThreadCheckpointSummaries } from "@t3tools/client-runtime/state/thread-checkpoints";
import {
  resolveThreadGitCheckout,
  reviewRepositoryChoices,
  reviewSectionForRepository,
  reviewTurnDiffText,
} from "@t3tools/client-runtime/state/thread-repositories";
import { buildCheckpointDiffTargets } from "@t3tools/client-runtime/state/threads";
import {
  branchChangesStatusRevision,
  revisionedQuery,
  workingTreeStatusRevision,
} from "@t3tools/client-runtime/state/revisionedQuery";
import { AuthSourceControlWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { VcsStatusResult } from "@t3tools/contracts/git";
import {
  buildReviewCommentTarget,
  formatReviewSelectedRangeLabel,
  getSelectedReviewCommentLines,
} from "@t3tools/shared/reviewCommentFormat";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg, plural, part } from "gt-i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "nitro-ui-core";
import { type StackNavigationProp, useNavigation, useRoute } from "nitro-ui-navigation";
import { Text, View } from "nitro-ui-renderer";

import { useLocale, useMessages } from "../../i18n/messages.ts";
import { usePullRefresh } from "../../lib/usePullRefresh.ts";
import {
  SplitInspector,
  type SplitInspectorConfig,
  useCanUseSplitInspector,
  useOptionalSplitView,
} from "../../navigation/splitView.ts";
import type { DetailRoutes } from "../../routes.ts";
import { filesystemEnvironment, useFilesystemReadAccess } from "../../state/filesystem.ts";
import { commandError, formatQueryError } from "../../state/forge.ts";
import { useOptionalAtomValue } from "../../state/optionalAtom.ts";
import { orchestrationEnvironment } from "../../state/orchestration.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { reviewEnvironment } from "../../state/review.ts";
import { projectEnvironment } from "../../state/projects.ts";
import { useEnvironmentScope } from "../../state/server.ts";
import { vcsEnvironment } from "../../state/vcs.ts";
import {
  addReviewComment,
  pendingReviewCommentsAtom,
  relocateReviewComments,
} from "../../state/reviewComments.ts";
import { Button } from "../../ui/Button.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { preferencesAtom, readPreferences, savePreferences } from "../../state/preferences.ts";
import { useTheme } from "../../ui/theme.ts";
import { alert, chooseOption, confirm, showAlert } from "../../ui/uikit.ts";
import { ListMessage } from "../forge/ForgeUI.tsx";
import { useThreadWorkspace } from "../files/threadWorkspace.ts";
import { useHardwareKeyboardCommand } from "../keyboard/hardwareKeyboardCommands.ts";
import { ChangedFilesInspectorPane } from "./ChangedFilesInspectorPane.tsx";
import {
  type DiffEditTarget,
  diffEditScope,
  gitDiffPreview,
  stepDiffEdit,
  useDiffEditHistory,
  workspaceFilePath,
} from "./diffFileEdits.ts";
import { getCachedNativeReviewDiffData } from "./nativeReviewDiffAdapter.ts";
import {
  EMPTY_REVIEW_COMMENT_SELECTION,
  inlineReviewComment,
  isSameReviewCommentSelectionScope,
  reviewCommentSelectionAtom,
} from "./reviewCommentSelection.ts";
import { type ReviewDiffHandle, ReviewDiffView } from "./ReviewDiffView.tsx";
import { ThreadPullRequestBar } from "./ThreadPullRequestBar.tsx";
import {
  applyReviewDiffMetadata,
  buildReviewSectionItems,
  getCachedReviewParsedDiff,
  getReadyReviewCheckpoints,
  getReviewSectionIdForCheckpoint,
  type ReviewGitSectionKind,
  resolveReviewSelectedSectionId,
  reviewDefaultSectionFor,
} from "./reviewModel.ts";
import { useFloatingBottom } from "../../ui/bottomInsets.ts";
import { useSafeArea } from "../../ui/safeArea.ts";

/**
 * A git preview of the thread's folder, or nothing while it cannot be read. It follows Git
 * status too: a checkout, pull or reset outside a turn moves no workspace mutation id.
 */
function useGitPreview(
  environmentId: EnvironmentId,
  cwd: string | null,
  sourceKind: ReviewGitSectionKind,
  status: VcsStatusResult | null,
  ignoreWhitespace: boolean,
) {
  const detail =
    sourceKind === "working-tree"
      ? workingTreeStatusRevision(status)
      : branchChangesStatusRevision(status);
  const atom =
    cwd === null
      ? null
      : revisionedQuery(
          gitDiffPreview({ environmentId, cwd, sourceKind }, ignoreWhitespace),
          null,
          detail === undefined ? {} : { detail },
        );
  return { atom, result: useOptionalAtomValue(atom) };
}

export interface ThreadReviewInspectorProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly onMaximize: () => void;
}

/**
 * apps/mobile's ReviewSheet for a thread: each turn's diff, its branch's changes and its
 * uncommitted files in the native diff. Tapping a line (or a long press, then the range's end)
 * comments on it; comments wait in the thread's next message.
 */
export function ThreadReviewScreen(props?: { readonly inspector?: ThreadReviewInspectorProps }) {
  const m = useMessages();
  const locale = useLocale();
  const theme = useTheme();
  const insets = useSafeArea("left", "right");
  const selectionBarBottom = useFloatingBottom(12);
  const quoteBarBottom = useFloatingBottom(16);
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const routeParams = useRoute().params as DetailRoutes["ThreadReview"];
  const inspector = props?.inspector;
  const environmentId = inspector?.environmentId ?? routeParams.environmentId;
  const threadId = inspector?.threadId ?? routeParams.threadId;
  const canUseInspector = useCanUseSplitInspector() && inspector === undefined;
  const split = useOptionalSplitView();
  const [threadRef] = useState<ScopedThreadRef>(() => ({
    environmentId,
    threadId,
  }));
  const { thread, cwd, projectName, project, worktreePath } = useThreadWorkspace(threadRef);
  const access = useFilesystemReadAccess(environmentId);
  const [repositoryPath, setRepositoryPath] = useState<string | null>(null);
  const taskFolderAtom =
    access.canReadFiles && worktreePath != null
      ? filesystemEnvironment.taskFolder({ environmentId, input: { worktreePath } })
      : null;
  const foldersAtom =
    access.canReadFiles && worktreePath == null && project?.trackedFolders?.length
      ? filesystemEnvironment.listFolders({ environmentId, input: { projectId: project.id } })
      : null;
  const taskFolder = useOptionalAtomValue(taskFolderAtom);
  const folders = useOptionalAtomValue(foldersAtom);
  const discovery = taskFolder ?? folders;
  const rootStatus = useOptionalAtomValue(
    access.canReadFiles && cwd !== null
      ? vcsEnvironment.status({ environmentId, input: { cwd, includeRemote: false } })
      : null,
  );
  const checkout = resolveThreadGitCheckout({
    projection: thread?.projection ?? null,
    taskFolder:
      taskFolder === null
        ? null
        : (AsyncResult.getOrElse(taskFolder, () => null)?.taskFolder ?? null),
    folders:
      folders === null ? null : (AsyncResult.getOrElse(folders, () => null)?.folders ?? null),
    threadCwd: cwd,
    threadFolderIsRepo:
      rootStatus === null || (AsyncResult.getOrElse(rootStatus, () => null)?.isRepo ?? true),
    repositoryPath,
    isPending: discovery?._tag === "Initial",
    discoveryError: discovery?._tag === "Failure" ? formatQueryError(discovery.cause) : null,
  });
  const choices = reviewRepositoryChoices(checkout, projectName);
  const gitCwd = access.canReadFiles ? checkout.gitCwd : null;
  const repositoryStatus = useOptionalAtomValue(
    gitCwd !== null && checkout.gitRepository !== null
      ? vcsEnvironment.status({ environmentId, input: { cwd: gitCwd, includeRemote: false } })
      : null,
  );
  const statusResult = checkout.gitRepository === null ? rootStatus : repositoryStatus;
  const status = statusResult === null ? null : AsyncResult.getOrElse(statusResult, () => null);
  const ignoreWhitespace = useAtomValue(preferencesAtom, (p) => p.diffIgnoreWhitespace);
  const workingTree = useGitPreview(
    environmentId,
    gitCwd,
    "working-tree",
    status,
    ignoreWhitespace,
  );
  const branch = useGitPreview(environmentId, gitCwd, "branch-range", status, ignoreWhitespace);
  const previewFor = (kind: ReviewGitSectionKind) =>
    kind === "working-tree" ? workingTree : branch;
  const gitSections = [workingTree, branch].flatMap(
    ({ result }) =>
      AsyncResult.getOrElse(result ?? AsyncResult.initial(), () => null)?.sources ?? [],
  );
  const gitState = (kind: ReviewGitSectionKind) => {
    if (access.isPending || checkout.gitRepositoryResolving) return "loading" as const;
    if (checkout.gitRepositoryError) return "failed" as const;
    const { result } = previewFor(kind);
    if (result === null) return null;
    if (result._tag === "Failure") return "failed" as const;
    return result._tag === "Initial" || result.waiting ? ("loading" as const) : null;
  };

  const checkpoints = useMemo(
    () =>
      getReadyReviewCheckpoints(
        thread === null ? [] : deriveThreadCheckpointSummaries(thread.projection),
      ),
    [thread],
  );
  // A reply's changes, or a file link's Open diff, names a turn; the selection starts on it.
  const target = inspector === undefined ? routeParams : null;
  const [storedSectionId, setStoredSectionId] = useState<string | null>(() =>
    target?.turnCount === undefined
      ? null
      : getReviewSectionIdForCheckpoint({ checkpointTurnCount: target.turnCount }),
  );
  const baseSections = buildReviewSectionItems({
    checkpoints,
    gitSections,
    turnDiffById: {},
    gitSectionStates: {
      "working-tree": gitState("working-tree"),
      "branch-range": gitState("branch-range"),
    },
    rootName: projectName,
    resolve: m,
  });
  const defaultSection = useAtomValue(preferencesAtom, (p) => p.reviewDefaultSection);
  const selectedId = resolveReviewSelectedSectionId(baseSections, storedSectionId, defaultSection);
  const checkpoint =
    checkpoints.find((item) => getReviewSectionIdForCheckpoint(item) === selectedId) ?? null;

  const turnAtom = useMemo(() => {
    const targets = buildCheckpointDiffTargets({
      environmentId,
      threadId,
      fromTurnCount: checkpoint === null ? null : Math.max(0, checkpoint.checkpointTurnCount - 1),
      toTurnCount: checkpoint?.checkpointTurnCount ?? null,
      ignoreWhitespace,
    });
    return targets.fullThread !== null
      ? orchestrationEnvironment.fullThreadDiff(targets.fullThread)
      : targets.turn !== null
        ? orchestrationEnvironment.turnDiff(targets.turn)
        : null;
  }, [checkpoint, environmentId, ignoreWhitespace, threadId]);
  const turnResult = useOptionalAtomValue(turnAtom);
  const turnDiff = turnResult === null ? null : AsyncResult.getOrElse(turnResult, () => null);
  const turnText = useMemo(
    () => (turnDiff === null ? null : reviewTurnDiffText(turnDiff)),
    [turnDiff],
  );

  const baseSection = baseSections.find((item) => item.id === selectedId) ?? null;
  const section =
    baseSection?.kind === "turn" && turnText !== null
      ? { ...baseSection, diff: turnText }
      : baseSection === null
        ? null
        : reviewSectionForRepository(baseSection, checkout.gitRepository);
  const sectionKey = `${cwd ?? ""}:${section?.id ?? "none"}`;
  const diffText = section?.diff;
  const files = section?.files;
  const truncated = section?.truncated;
  const source = section?.source;
  const parsed = useMemo(
    () =>
      applyReviewDiffMetadata(
        getCachedReviewParsedDiff(diffText, sectionKey, m, locale),
        {
          ...(files === undefined ? {} : { files }),
          ...(truncated === undefined ? {} : { truncated }),
          ...(source === undefined ? {} : { source }),
        },
        m,
      ),
    [diffText, files, truncated, source, sectionKey, m, locale],
  );
  const pending = useAtomValue(pendingReviewCommentsAtom(threadRef));
  const sectionId = section?.id;
  // Pending comments live in an app atom; a refreshed diff moves the lines they quote.
  useEffect(() => {
    if (sectionId === undefined || parsed.kind !== "files") return;
    relocateReviewComments(threadRef, sectionId, parsed.files);
  }, [parsed, sectionId, threadRef]);
  const comments = useMemo(
    () =>
      pending
        .filter(
          (comment) =>
            comment.record.sectionId === section?.id && comment.record.text.trim().length > 0,
        )
        .map(inlineReviewComment),
    [pending, section?.id],
  );

  const defaultWordWrap = useAtomValue(preferencesAtom, (p) => p.codeWordBreak);
  const [wordWrapOverride, setWordWrapOverride] = useState<boolean | null>(null);
  const wordWrap = wordWrapOverride ?? defaultWordWrap;
  const setWordWrap = (update: (current: boolean) => boolean) =>
    setWordWrapOverride((current) => update(current ?? defaultWordWrap));
  const startsFolded = useAtomValue(preferencesAtom, (p) => p.diffFilesCollapsed);
  // Viewed files start collapsed; these are the files opened or closed against that.
  const [folds, setFolds] = useState<FileDiffFoldChoices>(new Map());
  const [collapsedComments, setCollapsedComments] = useState<ReadonlySet<string>>(new Set());
  const handle = useRef<ReviewDiffHandle | null>(null);

  const viewedFiles = useAtomValue(preferencesAtom, (p) => p.reviewViewedFiles);
  const viewedScope = section === null ? null : `${environmentId}:${threadId}:${section.id}`;
  const fileMarks = useMemo(() => {
    const marks = new Map<string, { readonly key: string; readonly identity: string }>();
    if (viewedScope === null || parsed.kind !== "files") return marks;
    const stats = new Map(files?.map((stat) => [stat.path, stat]));
    for (const file of parsed.files) {
      marks.set(file.id, {
        key: reviewViewedFileKey(viewedScope, file.path),
        identity: reviewFileIdentity(stats.get(file.path) ?? file),
      });
    }
    return marks;
  }, [parsed, files, viewedScope]);
  const viewed = useMemo(() => {
    const ids = new Set<string>();
    for (const [fileId, mark] of fileMarks) {
      if (isReviewFileViewed(viewedFiles, mark.key, mark.identity)) ids.add(fileId);
    }
    return ids;
  }, [fileMarks, viewedFiles]);
  // Viewed files go last in both the changed-files list and the diff, so what is left comes first.
  const ordered = useMemo(() => {
    if (parsed.kind !== "files") return parsed;
    const orderedFiles = orderReviewFilesViewedLast(parsed.files, (file) => viewed.has(file.id));
    return orderedFiles === parsed.files ? parsed : { ...parsed, files: orderedFiles };
  }, [parsed, viewed]);
  const data = useMemo(
    () => getCachedNativeReviewDiffData({ parsedDiff: ordered, comments, locale, resolve: m }),
    [ordered, comments, locale, m],
  );
  const openedFileId =
    target?.path !== undefined &&
    target.turnCount !== undefined &&
    section?.id === getReviewSectionIdForCheckpoint({ checkpointTurnCount: target.turnCount })
      ? data.files.find((file) => file.path === target.path)?.id
      : undefined;
  const collapsed = data.files
    .filter((file) =>
      isFileDiffCollapsed(
        file.id,
        startsFolded && file.id !== openedFileId ? "folded" : null,
        folds,
        viewed.has(file.id),
      ),
    )
    .map((file) => file.id);
  const toggleViewed = (fileId: string) => {
    const mark = fileMarks.get(fileId);
    if (mark === undefined) return;
    const marking = !viewed.has(fileId);
    void savePreferences({
      reviewViewedFiles: setReviewFileViewed(
        readPreferences().reviewViewedFiles,
        mark.key,
        mark.identity,
        marking,
      ),
    });
    // Marking a file viewed closes it; unmarking opens it again. The mark itself folds the file, so
    // one that changes and loses its mark opens too.
    setFolds((current) =>
      withFileDiffFold(current, fileId, startsFolded && !marking ? false : undefined),
    );
  };

  const canDiscard = useEnvironmentScope(environmentId, AuthSourceControlWriteScope);
  const discardBase =
    !canDiscard || gitCwd === null || section === null
      ? null
      : section.kind === "working-tree"
        ? { sourceKind: "working-tree" as const }
        : section.kind === "branch-range" && section.source?.mergeBase !== undefined
          ? { sourceKind: "branch-range" as const, mergeBase: section.source.mergeBase }
          : null;
  const discardFile =
    discardBase === null || gitCwd === null
      ? null
      : async (fileId: string) => {
          const file = parsed.kind === "files" ? parsed.files.find((f) => f.id === fileId) : null;
          if (file == null) return;
          const confirmed = await confirm({
            title: m(msg`Discard changes to ${{ path: file.path }}?`),
            message: m(
              msg("The file goes back to how it was before these changes. This can't be undone."),
            ),
            confirmText: m(msg("Discard")),
            destructive: true,
          });
          if (!confirmed) return;
          const result = await runAtomCommand(
            appAtomRegistry,
            reviewEnvironment.discardFileChanges,
            {
              environmentId,
              input: {
                cwd: gitCwd,
                path: file.path,
                previousPath: file.previousPath,
                ...discardBase,
              },
            },
            { reportFailure: false },
          );
          if (AsyncResult.isFailure(result)) {
            void showAlert(m(msg("Could not discard changes")), commandError(result) ?? "");
            return;
          }
          const { atom } = previewFor(discardBase.sourceKind);
          if (atom !== null) appAtomRegistry.refresh(atom);
        };

  // Only a diff whose new side is the working tree shows text that a save would change.
  const canWriteFiles = useAtomValue(projectEnvironment.writeFile.permissionAtom(environmentId));
  const editSource = section?.source;
  const rootPath = status?.workingTree.rootPath;
  const editKind =
    section?.kind === "working-tree" ||
    (section?.kind === "branch-range" && editSource?.mergeBase !== undefined)
      ? section.kind
      : null;
  const editTarget: DiffEditTarget | null =
    !canWriteFiles ||
    gitCwd === null ||
    section === null ||
    editSource === undefined ||
    editKind === null
      ? null
      : {
          environmentId,
          threadId,
          sectionId: section.id,
          cwd: gitCwd,
          sourceKind: editKind,
          baseRef: editSource.baseRef,
          headRef: editSource.headRef,
          ...(rootPath === undefined ? {} : { rootPath }),
        };
  const editHistory = useDiffEditHistory(editTarget === null ? null : diffEditScope(editTarget));
  const stepEdit = (direction: "undo" | "redo") =>
    editTarget !== null && stepDiffEdit(editTarget, direction);
  useHardwareKeyboardCommand(editTarget === null ? [] : ["editUndo", "editRedo"], (command) =>
    stepEdit(command === "editRedo" ? "redo" : "undo"),
  );
  // Deleted files have nothing to edit; one without hunks is binary or empty.
  const editFile =
    editTarget === null
      ? null
      : (fileId: string) => {
          const file = parsed.kind === "files" ? parsed.files.find((f) => f.id === fileId) : null;
          if (
            file == null ||
            file.changeType === "deleted" ||
            file.withheld === true ||
            (file.hunks?.length ?? 0) === 0 ||
            workspaceFilePath(editTarget, file.path) === null
          ) {
            return null;
          }
          return () =>
            navigation.push("ThreadReviewEdit", {
              ...editTarget,
              path: file.path,
              previousPath: file.previousPath,
              changeType: file.changeType,
            });
        };

  const scope =
    section === null
      ? null
      : {
          key: JSON.stringify([environmentId, threadId, section.id]),
          content: section.source?.diffHash ?? section.diff,
        };
  const storedSelection = useAtomValue(reviewCommentSelectionAtom);
  const selection = isSameReviewCommentSelectionScope(storedSelection.scope, scope)
    ? storedSelection
    : EMPTY_REVIEW_COMMENT_SELECTION;
  const rangeTarget =
    selection.target !== null && selection.target.startIndex !== selection.target.endIndex
      ? selection.target
      : null;
  const selectedRowIds = rangeTarget
    ? getSelectedReviewCommentLines(rangeTarget).flatMap((line) => {
        const rowId = data.rowIdByCommentLineId.get(line.id);
        return rowId === undefined ? [] : [rowId];
      })
    : selection.pending
      ? [selection.pending.rowId]
      : [];
  const openComment = () => navigation.push("ThreadReviewComment", { ...threadRef });
  const clearSelection = () =>
    appAtomRegistry.set(reviewCommentSelectionAtom, EMPTY_REVIEW_COMMENT_SELECTION);
  const [quotedCount, setQuotedCount] = useState(0);
  useEffect(() => {
    if (quotedCount === 0) return;
    const timer = setTimeout(() => setQuotedCount(0), 2200);
    return () => clearTimeout(timer);
  }, [quotedCount]);
  const quoteRange = () => {
    if (rangeTarget === null) return;
    if (!addReviewComment(threadRef, rangeTarget, "")) {
      alert(
        m(msg("Too many context items")),
        m(msg("Remove some context from the draft and try again.")),
      );
      return;
    }
    clearSelection();
    setQuotedCount((count) => count + 1);
  };
  const quoteIcon = Platform.OS === "ios" ? "quote.bubble" : "text.bubble";

  const onPressLine = (rowId: string, gesture: "tap" | "longPress") => {
    if (section === null || scope === null) return;
    const target = data.commentTargetsByRowId.get(rowId);
    if (target === undefined) return;
    const base = {
      sectionId: section.id,
      sectionTitle: section.title,
      filePath: target.filePath,
      lines: target.lines,
    };
    if (gesture === "longPress") {
      appAtomRegistry.set(reviewCommentSelectionAtom, {
        scope,
        target: null,
        pending: { ...base, lineIndex: target.lineIndex, rowId },
      });
      return;
    }
    const pendingRange = selection.pending;
    if (pendingRange !== null && pendingRange.filePath === target.filePath) {
      appAtomRegistry.set(reviewCommentSelectionAtom, {
        scope,
        target: buildReviewCommentTarget(pendingRange, pendingRange.lineIndex, target.lineIndex),
        pending: pendingRange,
      });
      return;
    }
    appAtomRegistry.set(reviewCommentSelectionAtom, {
      scope,
      target: { ...base, startIndex: target.lineIndex, endIndex: target.lineIndex },
      pending: null,
    });
    openComment();
  };

  const loading =
    section?.kind === "turn"
      ? turnResult === null || turnResult._tag === "Initial" || turnResult.waiting
      : section !== null && (section.isLoading || access.isPending);
  const error =
    section?.kind === "turn"
      ? turnResult?._tag === "Failure"
        ? formatQueryError(turnResult.cause)
        : null
      : section !== null
        ? (() => {
            if (checkout.gitRepositoryError) return checkout.gitRepositoryError;
            const { result } = previewFor(section.kind);
            return result?._tag === "Failure" ? formatQueryError(result.cause) : null;
          })()
        : !access.canReadFiles && !access.isPending
          ? (access.error ?? m(msg("This connection cannot read local diffs.")))
          : null;
  const empty =
    data.rows.length === 0
      ? error
        ? {
            icon: "exclamationmark.triangle",
            title: m(msg("Couldn't load changes")),
            detail: error,
          }
        : section === null && cwd === null
          ? { icon: "ellipsis", title: m(msg("Loading the thread's folder")), detail: "" }
          : loading || (section === null && access.isPending)
            ? { icon: "ellipsis", title: m(msg("Loading changes")), detail: "" }
            : section === null
              ? { icon: "checkmark.circle", title: m(msg("No changes")), detail: "" }
              : {
                  icon: "checkmark.circle",
                  title:
                    section.kind === "working-tree"
                      ? m(msg("No uncommitted changes"))
                      : m(msg("No changes")),
                  detail: section.subtitle ?? "",
                }
      : null;

  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  // The diff reports no file while scrolled to its top, where the first file starts.
  const [visibleFileId, setVisibleFileId] = useState<string | null>(null);
  const visibleFile = data.files.find((file) => file.id === visibleFileId) ?? data.files[0] ?? null;
  const editVisibleFile = visibleFile === null ? null : (editFile?.(visibleFile.id) ?? null);
  const fileMenu =
    visibleFile === null
      ? null
      : {
          title: visibleFile.path,
          items: [
            viewed.has(visibleFile.id)
              ? {
                  id: "unview",
                  title: m(msg("Mark as not viewed")),
                  icon: "circle",
                  onPress: () => toggleViewed(visibleFile.id),
                }
              : {
                  id: "view",
                  title: m(msg("Mark as viewed")),
                  icon: "checkmark.circle",
                  onPress: () => toggleViewed(visibleFile.id),
                },
            ...(editVisibleFile === null
              ? []
              : [
                  {
                    id: "edit",
                    title: m(msg("Edit file")),
                    icon: "pencil",
                    onPress: editVisibleFile,
                  },
                ]),
            ...(discardFile === null
              ? []
              : [
                  {
                    id: "discard",
                    title: m(msg("Discard changes")),
                    icon: "arrow.uturn.backward",
                    destructive: true,
                    onPress: () => void discardFile(visibleFile.id),
                  },
                ]),
          ],
        };
  const scrollToChangedFile = (fileId: string) => {
    setSelectedFileId(fileId);
    setFolds((current) => withFileDiffFold(current, fileId, false));
    handle.current?.scrollToFile(fileId);
  };
  const jumpToFile = () => {
    if (canUseInspector && split !== null && data.files.length > 0) {
      if (split.isInspectorVisible) split.hideInspector();
      else split.showInspector();
      return;
    }
    void chooseOption(
      m(msg("Jump to file")),
      data.files.map((file) => ({
        title: `${file.path}  +${file.additions} −${file.deletions}`,
        selected: viewed.has(file.id),
      })),
    ).then((index) => {
      const file = data.files[index];
      if (file === undefined) return;
      scrollToChangedFile(file.id);
    });
  };
  // Which files are viewed sets the list's order, so the pane re-renders when that set changes.
  const filesRevision = `${sectionKey}:${data.files.length}:${[...viewed].join("\n")}:${selectedFileId ?? ""}:${discardFile === null ? 0 : 1}:${editTarget === null ? 0 : 1}`;
  const inspectorConfig: SplitInspectorConfig | null =
    !canUseInspector || data.files.length === 0
      ? null
      : {
          active: "changes",
          revealKey: `${environmentId}:${threadId}`,
          revision: filesRevision,
          panes: [
            {
              key: "changes",
              title: m(msg("Changed files")),
              render: () => (
                <ChangedFilesInspectorPane
                  files={data.files}
                  viewedIds={viewed}
                  selectedFileId={selectedFileId}
                  onSelectFile={scrollToChangedFile}
                  onToggleViewedFile={toggleViewed}
                  onDiscardFile={discardFile === null ? null : (fileId) => void discardFile(fileId)}
                  editFile={(fileId) => editFile?.(fileId) ?? null}
                />
              ),
            },
          ],
        };

  const reload = async () => {
    const options = { refresh: true, reportFailure: false, reportDefect: false };
    if (section?.kind === "turn") {
      if (turnAtom !== null) await executeAtomQuery(appAtomRegistry, turnAtom, options);
      return;
    }
    if (checkout.gitRepositoryError) {
      if (taskFolderAtom) appAtomRegistry.refresh(taskFolderAtom);
      if (foldersAtom) appAtomRegistry.refresh(foldersAtom);
      return;
    }
    const { atom } = section === null ? branch : previewFor(section.kind);
    if (atom !== null) await executeAtomQuery(appAtomRegistry, atom, options);
  };
  const pull = usePullRefresh(reload);

  const commentCount = pending.length;
  const subtitle = [
    section?.kind === "turn" ? null : checkout.gitRepository?.name,
    section?.kind === "working-tree" && checkout.gitRepository
      ? status?.refName
      : section?.subtitle,
    data.files.length > 0
      ? m(msg`${{ viewed: viewed.size }} of ${{ total: data.files.length }} files viewed`)
      : null,
    commentCount > 0
      ? m(
          msg`${plural({ count: commentCount }, { one: part`${{ count: commentCount }} comment`, other: part`${{ count: commentCount }} comments` })}`,
        )
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const selectionTitle = rangeTarget
    ? m(msg`Comment on ${{ range: formatReviewSelectedRangeLabel(rangeTarget) }}`)
    : selection.pending
      ? m(msg("Select range end"))
      : null;

  return (
    <View layout={{ flex: 1 }} style={{ background: theme.codeBackground }}>
      {canUseInspector ? <SplitInspector config={inspectorConfig} /> : null}
      <NavigationBar
        title={{
          text: baseSection?.title ?? m(msg("Review changes")),
          ...(subtitle ? { subtitle } : {}),
        }}
        actions={{
          items: [
            ...(editHistory.canUndo
              ? [{ id: "undo", title: m(msg("Undo")), systemImage: "arrow.uturn.backward" }]
              : []),
            ...(editHistory.canRedo
              ? [{ id: "redo", title: m(msg("Redo")), systemImage: "arrow.uturn.forward" }]
              : []),
            inspector === undefined
              ? { id: "files", title: m(msg("Jump to file")), systemImage: "list.bullet" }
              : {
                  id: "maximize",
                  title: m(msg("Expand")),
                  systemImage: "arrow.up.left.and.arrow.down.right",
                },
          ],
          onSelect: (id) => {
            if (id === "undo" || id === "redo") stepEdit(id);
            else if (id === "maximize") inspector?.onMaximize();
            else jumpToFile();
          },
        }}
        {...(fileMenu === null ? {} : { menu: fileMenu })}
        filters={{
          items: [
            ...baseSections.map((option) => ({
              id: option.id,
              title: option.title,
              ...(option.subtitle ? { subtitle: option.subtitle } : {}),
              group: m(msg({ context: "menu section, diff selection" })`Diff`),
              on: option.id === selectedId,
            })),
            ...choices.map((choice, index) => ({
              id: `repository:${index}`,
              title: choice.name,
              group: m(msg("Repositories")),
              on: choice.selected && section?.kind !== "turn",
            })),
            {
              id: "word-wrap",
              title: m(msg("Word wrap")),
              group: m(msg({ context: "menu section, display options" })`View`),
              on: wordWrap,
            },
          ],
          onSelect: (id) => {
            if (id === "word-wrap") return setWordWrap((wrap) => !wrap);
            const choice = choices.find((_, index) => id === `repository:${index}`);
            if (choice) {
              clearSelection();
              setRepositoryPath(choice.repositoryPath);
              if (!section || section.kind === "turn") setStoredSectionId("git:working-tree");
              return;
            }
            if (baseSections.some((option) => option.id === id)) {
              clearSelection();
              setStoredSectionId(id);
              const reviewDefaultSection = reviewDefaultSectionFor(baseSections, id);
              if (
                reviewDefaultSection !== null &&
                readPreferences().reviewDefaultSection !== reviewDefaultSection
              ) {
                void savePreferences({ reviewDefaultSection });
              }
            }
          },
        }}
      />
      <ThreadPullRequestBar threadRef={threadRef} />
      {empty ? (
        <ListMessage
          {...empty}
          {...(error && checkout.gitRepositoryError && section?.kind !== "turn"
            ? { actionLabel: m(msg("Retry")), onAction: pull.onRefresh }
            : {})}
        />
      ) : (
        <ReviewDiffView
          data={data}
          contentResetKey={sectionKey}
          initialFileId={openedFileId}
          collapsedFileIds={collapsed}
          viewedFileIds={[...viewed]}
          selectedRowIds={selectedRowIds}
          collapsedCommentIds={[...collapsedComments]}
          wordWrap={wordWrap}
          extraBottomInset={selectionTitle !== null ? 80 : 0}
          handle={handle}
          refreshing={loading || pull.refreshing}
          onPressLine={onPressLine}
          onToggleComment={(commentId) =>
            setCollapsedComments((current) => toggled(current, commentId))
          }
          onToggleFile={(fileId) =>
            setFolds((current) => withFileDiffFold(current, fileId, !collapsed.includes(fileId)))
          }
          onToggleViewedFile={toggleViewed}
          onVisibleFileChange={setVisibleFileId}
          onPullToRefresh={pull.onRefresh}
        />
      )}
      {selectionTitle === null ? null : (
        <View
          layout={{
            position: "absolute",
            left: insets.left + 16,
            right: insets.right + 16,
            bottom: selectionBarBottom,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingLeft: 16,
            paddingRight: 8,
            paddingTop: 8,
            paddingBottom: 8,
          }}
          style={{ background: theme.groupedCard, cornerRadius: 28 }}
        >
          <Text
            fontSize={15}
            fontWeight="medium"
            color={theme.foreground}
            numberOfLines={1}
            iosRenderer="core-text"
            layout={{ flex: 1 }}
          >
            {selectionTitle}
          </Text>
          {rangeTarget ? (
            <>
              <Button
                label={m(msg({ context: "verb, quotes selected code into the prompt" })`Quote`)}
                icon={quoteIcon}
                tone="primary"
                compact
                onPress={quoteRange}
              />
              <Button
                label={m(msg({ context: "verb, submit button" })`Comment`)}
                icon="text.bubble"
                tone="secondary"
                compact
                onPress={openComment}
              />
            </>
          ) : null}
          <Pressable
            onPress={clearSelection}
            accessibilityTitle={m(msg("Clear line selection"))}
            layout={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
          >
            <Icon name="xmark" size={15} color={theme.secondary} />
          </Pressable>
        </View>
      )}
      {selectionTitle === null && quotedCount > 0 ? (
        <View
          layout={{
            position: "absolute",
            left: insets.left + 24,
            right: insets.right + 24,
            bottom: quoteBarBottom,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            paddingLeft: 16,
            paddingRight: 16,
            paddingTop: 10,
            paddingBottom: 10,
          }}
          style={{ background: theme.groupedCard, cornerRadius: 22 }}
        >
          <Icon name="checkmark.circle" size={16} color={theme.foreground} />
          <Text fontSize={14} fontWeight="medium" color={theme.foreground} iosRenderer="label">
            {m(msg("Quoted in draft"))}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function toggled(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}
