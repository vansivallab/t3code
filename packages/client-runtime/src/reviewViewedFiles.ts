import * as Schema from "effect/Schema";

/**
 * Files a reviewer marked viewed on this device, by `reviewViewedFileKey`, each with the identity
 * the file had when marked. A file whose identity changed since then reads as not viewed.
 */
export const ReviewViewedFiles = Schema.Record(Schema.String, Schema.String);
export type ReviewViewedFiles = typeof ReviewViewedFiles.Type;

export const EMPTY_REVIEW_VIEWED_FILES: ReviewViewedFiles = Object.freeze({});

const MAX_REVIEW_VIEWED_FILES = 2_000;

/** `scope` names one diff a client shows, such as a thread's uncommitted changes. */
export function reviewViewedFileKey(scope: string, path: string): string {
  return `${scope}\u0000${path}`;
}

/**
 * A Git diff's file has a content fingerprint; older servers and turn diffs give line counts
 * instead, which a later edit almost always changes.
 */
export function reviewFileIdentity(
  file:
    | {
        readonly fingerprint?: string | undefined;
        readonly additions?: number | undefined;
        readonly deletions?: number | undefined;
      }
    | undefined,
): string {
  if (file?.fingerprint) return file.fingerprint;
  if (file?.additions !== undefined || file?.deletions !== undefined) {
    return `+${file.additions ?? 0}-${file.deletions ?? 0}`;
  }
  return "";
}

export function isReviewFileViewed(
  viewed: ReviewViewedFiles,
  key: string,
  identity: string,
): boolean {
  return viewed[key] === identity;
}

/** Keeps the newest marks once there are too many, so the stored record stays small. */
export function setReviewFileViewed(
  viewed: ReviewViewedFiles,
  key: string,
  identity: string,
  isViewed: boolean,
): ReviewViewedFiles {
  const { [key]: _previous, ...rest } = viewed;
  if (!isViewed) return rest;
  const entries = Object.entries(rest);
  entries.push([key, identity]);
  return Object.fromEntries(entries.slice(-MAX_REVIEW_VIEWED_FILES));
}

/** Viewed files go last, each group keeping its order, so what is left to review comes first. */
export function orderReviewFilesViewedLast<T>(
  files: ReadonlyArray<T>,
  isViewed: (file: T) => boolean,
): ReadonlyArray<T> {
  const pending: T[] = [];
  const viewed: T[] = [];
  for (const file of files) (isViewed(file) ? viewed : pending).push(file);
  return viewed.length === 0 ? files : [...pending, ...viewed];
}

export function countReviewFilesViewed(
  viewed: ReviewViewedFiles,
  files: ReadonlyArray<{ readonly key: string; readonly identity: string }>,
): number {
  let count = 0;
  for (const file of files) if (isReviewFileViewed(viewed, file.key, file.identity)) count++;
  return count;
}
