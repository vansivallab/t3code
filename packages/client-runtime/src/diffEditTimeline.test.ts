import { describe, expect, it } from "vite-plus/test";

import {
  EMPTY_DIFF_EDIT_TIMELINE,
  diffEditReplacement,
  recordDiffEdit,
} from "./diffEditTimeline.ts";

const step = (fileKey: string, before: string, after: string) => ({
  fileKey,
  filePath: fileKey,
  before,
  after,
});

describe("diff edit timeline", () => {
  it("joins a typing run in one file and starts a new step in another", () => {
    let timeline = recordDiffEdit(EMPTY_DIFF_EDIT_TIMELINE, step("a", "x", "xy"), false);
    timeline = recordDiffEdit(timeline, step("a", "xy", "xyz"), true);
    timeline = recordDiffEdit(timeline, step("b", "1", "12"), true);
    expect(timeline.undo).toEqual([step("a", "x", "xyz"), step("b", "1", "12")]);
  });

  it("replaces only the changed span and puts the caret after it", () => {
    expect(diffEditReplacement("one\ntwo\nthree", "one\ntWo\nthree")).toEqual({
      range: { start: { line: 1, character: 1 }, end: { line: 1, character: 2 } },
      newText: "W",
      caret: { line: 1, character: 2 },
    });
  });
});
