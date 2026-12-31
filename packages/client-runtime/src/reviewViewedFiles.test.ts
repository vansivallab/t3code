import { describe, expect, it } from "vite-plus/test";

import {
  EMPTY_REVIEW_VIEWED_FILES,
  countReviewFilesViewed,
  isReviewFileViewed,
  orderReviewFilesViewedLast,
  reviewFileIdentity,
  reviewViewedFileKey,
  setReviewFileViewed,
} from "./reviewViewedFiles.ts";

describe("review viewed files", () => {
  it("unmarks a file once its contents change", () => {
    const key = reviewViewedFileKey("thread:uncommitted", "src/a.ts");
    const before = reviewFileIdentity({ fingerprint: "abc", additions: 1, deletions: 0 });
    const viewed = setReviewFileViewed(EMPTY_REVIEW_VIEWED_FILES, key, before, true);

    expect(isReviewFileViewed(viewed, key, before)).toBe(true);
    expect(isReviewFileViewed(viewed, key, reviewFileIdentity({ fingerprint: "def" }))).toBe(false);
    expect(
      countReviewFilesViewed(viewed, [
        { key, identity: before },
        { key: reviewViewedFileKey("thread:uncommitted", "src/b.ts"), identity: "" },
      ]),
    ).toBe(1);
    expect(setReviewFileViewed(viewed, key, before, false)).toEqual({});
  });

  it("moves viewed files after the rest, keeping each group's order", () => {
    const viewed = new Set(["a", "c"]);
    expect(orderReviewFilesViewedLast(["a", "b", "c", "d"], (file) => viewed.has(file))).toEqual([
      "b",
      "d",
      "a",
      "c",
    ]);
  });

  it("drops the oldest marks past the cap", () => {
    const full = Object.fromEntries(
      Array.from({ length: 2_000 }, (_, index) => [`file-${index}`, ""]),
    );
    const viewed = setReviewFileViewed(full, "file-2000", "", true);
    expect(Object.keys(viewed)).toHaveLength(2_000);
    expect(viewed["file-0"]).toBeUndefined();
    expect(viewed["file-2000"]).toBe("");
  });
});
