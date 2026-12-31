import * as Schema from "effect/Schema";

/** One undoable change to one file: its text before and after. */
export const DiffEditStep = Schema.Struct({
  fileKey: Schema.String,
  filePath: Schema.String,
  before: Schema.String,
  after: Schema.String,
});
export type DiffEditStep = typeof DiffEditStep.Type;

/** Edits made in a diff across its files, oldest first; `redo` holds steps undone, newest last. */
export const DiffEditTimeline = Schema.Struct({
  undo: Schema.Array(DiffEditStep),
  redo: Schema.Array(DiffEditStep),
});
export type DiffEditTimeline = typeof DiffEditTimeline.Type;

export const EMPTY_DIFF_EDIT_TIMELINE: DiffEditTimeline = { undo: [], redo: [] };

const MAX_DIFF_EDIT_STEPS = 100;
// Each step stores whole texts, so very large files are left out of the timeline.
const MAX_DIFF_EDIT_STEP_CHARS = 400_000;

/**
 * Adds a change. `extends` joins it to the newest step when that step is the same file, as one
 * typing run is one undo; a new change clears what was undone.
 */
export function recordDiffEdit(
  timeline: DiffEditTimeline,
  change: DiffEditStep,
  extendsLast: boolean,
): DiffEditTimeline {
  if (change.before === change.after) return timeline;
  if (change.before.length + change.after.length > MAX_DIFF_EDIT_STEP_CHARS) {
    return { undo: timeline.undo.filter((step) => step.fileKey !== change.fileKey), redo: [] };
  }
  const last = timeline.undo.at(-1);
  if (extendsLast && last?.fileKey === change.fileKey && last.after === change.before) {
    const merged = { ...last, after: change.after };
    return {
      undo:
        merged.before === merged.after
          ? timeline.undo.slice(0, -1)
          : [...timeline.undo.slice(0, -1), merged],
      redo: [],
    };
  }
  return { undo: [...timeline.undo, change].slice(-MAX_DIFF_EDIT_STEPS), redo: [] };
}

/** The file changed outside the timeline, so its steps no longer apply. */
export function forgetDiffEditFile(timeline: DiffEditTimeline, fileKey: string): DiffEditTimeline {
  return {
    undo: timeline.undo.filter((step) => step.fileKey !== fileKey),
    redo: timeline.redo.filter((step) => step.fileKey !== fileKey),
  };
}

interface TextPosition {
  readonly line: number;
  readonly character: number;
}

function positionAt(text: string, offset: number): TextPosition {
  let line = 0;
  let lineStart = 0;
  for (let index = text.indexOf("\n"); index !== -1 && index < offset;) {
    line += 1;
    lineStart = index + 1;
    index = text.indexOf("\n", lineStart);
  }
  return { line, character: offset - lineStart };
}

/** The smallest single replacement that turns `from` into `to`, so the caret lands on the change. */
export function diffEditReplacement(from: string, to: string) {
  let prefix = 0;
  const shorter = Math.min(from.length, to.length);
  while (prefix < shorter && from[prefix] === to[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < shorter - prefix &&
    from[from.length - 1 - suffix] === to[to.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const newText = to.slice(prefix, to.length - suffix);
  return {
    range: { start: positionAt(from, prefix), end: positionAt(from, from.length - suffix) },
    newText,
    caret: positionAt(to, prefix + newText.length),
  };
}
