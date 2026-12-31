import { describe, expect, it } from "vite-plus/test";

import {
  EMPTY_DIFF_EDIT_TIMELINE,
  diffEditReplacement,
  recordDiffEdit,
  stepDiffEditOnDisk,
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

  it("drops the oldest steps once the history passes its size budget", () => {
    const text = "x".repeat(150_000);
    let timeline = EMPTY_DIFF_EDIT_TIMELINE;
    for (let index = 0; index < 20; index += 1) {
      timeline = recordDiffEdit(timeline, step(`f${index}`, text, `${text}${index}`), false);
    }
    const chars = timeline.undo.reduce((sum, s) => sum + s.before.length + s.after.length, 0);
    expect(chars).toBeLessThanOrEqual(1_000_000);
    expect(timeline.undo.at(-1)?.fileKey).toBe("f19");
    expect(timeline.undo.length).toBe(3);
  });

  it("replaces only the changed span and puts the caret after it", () => {
    expect(diffEditReplacement("one\ntwo\nthree", "one\ntWo\nthree")).toEqual({
      range: { start: { line: 1, character: 1 }, end: { line: 1, character: 2 } },
      newText: "W",
      caret: { line: 1, character: 2 },
    });
  });

  it("steps a closed file on disk only while it holds the step's text", async () => {
    const writes: string[] = [];
    const write = async (_: unknown, contents: string) => (writes.push(contents), true);
    const change = { step: step("b", "x", "y"), expected: "y", target: "x" };
    expect(
      await stepDiffEditOnDisk({ ...change, read: async () => "y\r\n".trimEnd(), write }),
    ).toBe("applied");
    expect(await stepDiffEditOnDisk({ ...change, read: async () => "edited", write })).toBe(
      "changed",
    );
    expect(await stepDiffEditOnDisk({ ...change, read: async () => undefined, write })).toBe(
      "failed",
    );
    expect(writes).toEqual(["x"]);
  });
});
