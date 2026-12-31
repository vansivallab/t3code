import {
  countReviewFilesViewed,
  isReviewFileViewed,
  reviewFileIdentity,
  reviewViewedFileKey,
  setReviewFileViewed,
  type ReviewViewedFiles,
} from "@t3tools/client-runtime/review-viewed-files";
import type { ReviewDiffFileStat } from "@t3tools/contracts/review";
import { useCallback, useMemo } from "react";

import { updateReviewExpandedFileIds } from "./reviewState";
import type { ReviewRenderableFile } from "./reviewModel";

// File ids are scoped to one diff text, so a refresh renames every file. Expansion is
// stored by path, which survives a refresh; the occurrence index keeps apart entries
// that share a path, such as the deletion and addition when a file becomes a symlink.
function getReviewFileExpansionKeys(
  files: ReadonlyArray<ReviewRenderableFile>,
): ReadonlyArray<string> {
  const seen = new Map<string, number>();
  return files.map((file) => {
    const occurrence = seen.get(file.path) ?? 0;
    seen.set(file.path, occurrence + 1);
    return `${occurrence}:${file.path}`;
  });
}

function getExpandedReviewFileKeys(
  keys: ReadonlyArray<string>,
  storedKeys: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const stored = new Set(storedKeys);
  return keys.filter((key) => stored.has(key));
}

function toggleReviewFileId(fileIds: ReadonlyArray<string>, fileId: string): ReadonlyArray<string> {
  return fileIds.includes(fileId) ? fileIds.filter((id) => id !== fileId) : [...fileIds, fileId];
}

function removeReviewFileId(fileIds: ReadonlyArray<string>, fileId: string): ReadonlyArray<string> {
  return fileIds.includes(fileId) ? fileIds.filter((id) => id !== fileId) : fileIds;
}

// A repository filter shows part of a section; what is stored for the rest of it stays.
function withStoredOutsideView(
  inView: ReadonlyArray<string>,
  stored: ReadonlyArray<string> | undefined,
  next: ReadonlyArray<string>,
): ReadonlyArray<string> {
  if (stored === undefined) return next;
  const visible = new Set(inView);
  const outside = stored.filter((entry) => !visible.has(entry));
  return outside.length === 0 ? next : [...outside, ...next];
}

export function useReviewFileVisibility(input: {
  readonly threadKey: string | null;
  readonly sectionId: string | null;
  readonly files: ReadonlyArray<ReviewRenderableFile>;
  /** Every file of the section; `files` is part of it under a repository filter. */
  readonly sectionFiles: ReadonlyArray<ReviewRenderableFile>;
  readonly cachedExpandedFileIds: ReadonlyArray<string> | undefined;
  /** A Git diff's per-file stats, whose fingerprints tell when a viewed file changed. */
  readonly fileStats: ReadonlyArray<ReviewDiffFileStat> | undefined;
  readonly viewedFiles: ReviewViewedFiles;
  readonly updateViewedFiles: (update: (current: ReviewViewedFiles) => ReviewViewedFiles) => void;
  /** Files start folded, except the one the diff was opened at. */
  readonly startsFolded: boolean;
  readonly openedPath?: string | undefined;
}) {
  const {
    cachedExpandedFileIds,
    fileStats,
    files,
    openedPath,
    sectionFiles,
    sectionId,
    startsFolded,
    threadKey,
    updateViewedFiles,
    viewedFiles,
  } = input;

  const expansionKeys = useMemo(() => getReviewFileExpansionKeys(files), [files]);
  // Nothing stored means every file is as it starts, which the first change has to write down.
  const sectionExpansionKeys = useMemo(() => {
    const keys = getReviewFileExpansionKeys(sectionFiles);
    return startsFolded
      ? keys.filter((_, index) => sectionFiles[index]!.path === openedPath)
      : keys;
  }, [openedPath, sectionFiles, startsFolded]);
  const expandedFileIds = useMemo(() => {
    const expandedKeys = new Set(
      getExpandedReviewFileKeys(expansionKeys, cachedExpandedFileIds ?? sectionExpansionKeys),
    );
    return files
      .filter((_, index) => expandedKeys.has(expansionKeys[index]!))
      .map((file) => file.id);
  }, [cachedExpandedFileIds, expansionKeys, files, sectionExpansionKeys]);
  const viewMarks = useMemo(() => {
    const marks = new Map<string, { readonly key: string; readonly identity: string }>();
    if (!threadKey || !sectionId) return marks;
    const statsByPath = new Map(fileStats?.map((stat) => [stat.path, stat]));
    for (const file of files) {
      marks.set(file.id, {
        key: reviewViewedFileKey(`${threadKey}:${sectionId}`, file.path),
        identity: reviewFileIdentity(statsByPath.get(file.path) ?? file),
      });
    }
    return marks;
  }, [fileStats, files, sectionId, threadKey]);
  const viewedFileIds = useMemo(
    () =>
      files
        .filter((file) => {
          const mark = viewMarks.get(file.id);
          return mark !== undefined && isReviewFileViewed(viewedFiles, mark.key, mark.identity);
        })
        .map((file) => file.id),
    [files, viewMarks, viewedFiles],
  );
  const collapsedFileIds = useMemo(() => {
    const expandedFileIdSet = new Set(expandedFileIds);
    return files.reduce<string[]>((fileIds, file) => {
      if (!expandedFileIdSet.has(file.id)) {
        fileIds.push(file.id);
      }
      return fileIds;
    }, []);
  }, [expandedFileIds, files]);

  const toggleExpandedFile = useCallback(
    (fileId: string) => {
      if (!threadKey || !sectionId) {
        return;
      }

      const key = expansionKeys[files.findIndex((file) => file.id === fileId)];
      if (key === undefined) {
        return;
      }
      updateReviewExpandedFileIds(threadKey, sectionId, (existing = sectionExpansionKeys) =>
        withStoredOutsideView(
          expansionKeys,
          existing,
          toggleReviewFileId(getExpandedReviewFileKeys(expansionKeys, existing), key),
        ),
      );
    },
    [expansionKeys, files, sectionExpansionKeys, sectionId, threadKey],
  );

  const toggleViewedFile = useCallback(
    (fileId: string) => {
      if (!threadKey || !sectionId) {
        return;
      }

      const mark = viewMarks.get(fileId);
      if (mark === undefined) {
        return;
      }
      const shouldCollapse = !viewedFileIds.includes(fileId);
      updateViewedFiles((current) =>
        setReviewFileViewed(current, mark.key, mark.identity, shouldCollapse),
      );

      const key = expansionKeys[files.findIndex((file) => file.id === fileId)];
      if (shouldCollapse && key !== undefined) {
        updateReviewExpandedFileIds(threadKey, sectionId, (existing = sectionExpansionKeys) =>
          withStoredOutsideView(
            expansionKeys,
            existing,
            removeReviewFileId(getExpandedReviewFileKeys(expansionKeys, existing), key),
          ),
        );
      }
    },
    [
      expansionKeys,
      files,
      sectionExpansionKeys,
      sectionId,
      threadKey,
      updateViewedFiles,
      viewMarks,
      viewedFileIds,
    ],
  );

  const countViewedFiles = (shown: ReadonlyArray<ReviewRenderableFile>) =>
    countReviewFilesViewed(
      viewedFiles,
      shown.flatMap((file) => viewMarks.get(file.id) ?? []),
    );

  return {
    expandedFileIds,
    viewedFileIds,
    collapsedFileIds,
    countViewedFiles,
    toggleExpandedFile,
    toggleViewedFile,
  };
}
