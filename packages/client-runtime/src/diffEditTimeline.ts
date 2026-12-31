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
// Each step stores whole texts, so very large files are left out of the timeline, and the oldest
// steps go once a diff's history passes its budget: it is stored, and storage is small.
const MAX_DIFF_EDIT_STEP_CHARS = 400_000;
const MAX_DIFF_EDIT_TIMELINE_CHARS = 1_000_000;

const stepChars = (step: DiffEditStep) => step.before.length + step.after.length;

function withinBudget(undo: ReadonlyArray<DiffEditStep>): DiffEditTimeline {
  let chars = 0;
  let keepFrom = undo.length;
  while (keepFrom > 0 && undo.length - keepFrom < MAX_DIFF_EDIT_STEPS) {
    const next = chars + stepChars(undo[keepFrom - 1]!);
    if (next > MAX_DIFF_EDIT_TIMELINE_CHARS) break;
    chars = next;
    keepFrom -= 1;
  }
  return { undo: undo.slice(keepFrom), redo: [] };
}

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
  if (stepChars(change) > MAX_DIFF_EDIT_STEP_CHARS) {
    return { undo: timeline.undo.filter((step) => step.fileKey !== change.fileKey), redo: [] };
  }
  const last = timeline.undo.at(-1);
  if (extendsLast && last?.fileKey === change.fileKey && last.after === change.before) {
    const merged = { ...last, after: change.after };
    return withinBudget(
      merged.before === merged.after
        ? timeline.undo.slice(0, -1)
        : [...timeline.undo.slice(0, -1), merged],
    );
  }
  return withinBudget([...timeline.undo, change]);
}

/** The step Undo or Redo would apply: the text the file must hold now, and the text it gets. */
export function nextDiffEditStep(timeline: DiffEditTimeline, direction: "undo" | "redo") {
  const step = (direction === "undo" ? timeline.undo : timeline.redo).at(-1);
  if (step === undefined) return null;
  return direction === "undo"
    ? { step, expected: step.after, target: step.before }
    : { step, expected: step.before, target: step.after };
}

/** Moves an applied step to the other stack; unchanged when `step` is no longer the newest. */
export function moveDiffEditStep(
  timeline: DiffEditTimeline,
  direction: "undo" | "redo",
  step: DiffEditStep,
): DiffEditTimeline {
  if ((direction === "undo" ? timeline.undo : timeline.redo).at(-1) !== step) return timeline;
  return direction === "undo"
    ? { undo: timeline.undo.slice(0, -1), redo: [...timeline.redo, step] }
    : { undo: [...timeline.undo, step], redo: timeline.redo.slice(0, -1) };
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

const sameText = (a: string, b: string) =>
  a.replaceAll("\r\n", "\n") === b.replaceAll("\r\n", "\n");

/**
 * Steps a file with no open editor on disk, only while it holds the step's text. On "changed" the
 * caller drops that file's steps; `read` gives null when unreadable, undefined when unsure.
 * The caller moves the step on its newest timeline, which may have grown meanwhile.
 */
export async function stepDiffEditOnDisk(input: {
  readonly step: DiffEditStep;
  readonly expected: string;
  readonly target: string;
  readonly read: (step: DiffEditStep) => Promise<string | null | undefined>;
  readonly write: (step: DiffEditStep, contents: string, current: string) => Promise<boolean>;
}): Promise<"applied" | "changed" | "failed"> {
  const current = await input.read(input.step);
  if (current === undefined) return "failed";
  if (current === null || !sameText(current, input.expected)) return "changed";
  return (await input.write(input.step, input.target, current)) ? "applied" : "failed";
}
