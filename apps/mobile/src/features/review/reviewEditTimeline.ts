import { useAtomValue } from "@effect/atom-react";
import {
  DiffEditTimeline,
  EMPTY_DIFF_EDIT_TIMELINE,
} from "@t3tools/client-runtime/diff-edit-timeline";
import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";
import { useEffect } from "react";

import { writeFileAtomically } from "../../lib/atomic-file";
import { SerializedAsyncQueue } from "../../lib/serialized-async-queue";
import { appAtomRegistry } from "../../state/atom-registry";

// Each scope's history is one file; only the most recently changed ones stay on the device.
const MAX_STORED_TIMELINES = 20;
const SAVE_DELAY_MS = 300;

const StoredTimeline = Schema.Struct({
  version: Schema.Literal(1),
  scope: Schema.String,
  timeline: DiffEditTimeline,
});
const decodeStoredTimeline = Schema.decodeUnknownSync(Schema.fromJsonString(StoredTimeline));

/** One undo history per review section of a thread's checkout, as on web. */
export function reviewEditScope(input: {
  readonly threadKey: string;
  readonly sectionId: string;
  readonly cwd: string;
}) {
  return `${input.threadKey}:${input.sectionId}:${input.cwd}`;
}

const timelineAtom = Atom.family((scope: string) =>
  Atom.make<DiffEditTimeline>(EMPTY_DIFF_EDIT_TIMELINE).pipe(
    Atom.keepAlive,
    Atom.withLabel(`mobile:review:edit-timeline:${scope}`),
  ),
);

const loads = new Map<string, Promise<void>>();
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const queue = new SerializedAsyncQueue();

// A scope holds a cwd, so its file is named by a hash; the file keeps the scope to check it.
function scopeFileName(scope: string) {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let index = 0; index < scope.length; index += 1) {
    const code = scope.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x5bd1e995);
  }
  return `${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}.json`;
}

async function timelineDirectory() {
  const { Directory, Paths } = await import("expo-file-system");
  const directory = new Directory(Paths.document, "review-edit-timelines");
  directory.create({ idempotent: true, intermediates: true });
  return directory;
}

async function timelineFile(scope: string) {
  const { File } = await import("expo-file-system");
  return new File(await timelineDirectory(), scopeFileName(scope));
}

/** Reads the stored history once; edits made before it arrives win over it. */
export function loadReviewEditTimeline(scope: string): Promise<void> {
  const existing = loads.get(scope);
  if (existing) return existing;
  const load = (async () => {
    try {
      const file = await timelineFile(scope);
      if (!file.exists) return;
      const stored = decodeStoredTimeline(await file.text());
      if (stored.scope !== scope) return;
      const atom = timelineAtom(scope);
      if (appAtomRegistry.get(atom) === EMPTY_DIFF_EDIT_TIMELINE) {
        appAtomRegistry.set(atom, stored.timeline);
      }
    } catch (error) {
      console.warn("[review] Could not read the edit history.", error);
    }
  })();
  loads.set(scope, load);
  return load;
}

async function persist(scope: string) {
  saveTimers.delete(scope);
  await queue.run(async () => {
    try {
      const timeline = appAtomRegistry.get(timelineAtom(scope));
      const file = await timelineFile(scope);
      if (timeline.undo.length === 0 && timeline.redo.length === 0) {
        if (file.exists) file.delete();
        return;
      }
      await writeFileAtomically(file, JSON.stringify({ version: 1, scope, timeline }));
      const { File } = await import("expo-file-system");
      const stored = (await timelineDirectory())
        .list()
        .flatMap((entry) => (entry instanceof File && entry.name.endsWith(".json") ? [entry] : []));
      if (stored.length <= MAX_STORED_TIMELINES) return;
      [...stored]
        .sort((left, right) => (right.modificationTime ?? 0) - (left.modificationTime ?? 0))
        .slice(MAX_STORED_TIMELINES)
        .forEach((entry) => entry.delete());
    } catch (error) {
      console.warn("[review] Could not store the edit history.", error);
    }
  });
}

export function readReviewEditTimeline(scope: string): DiffEditTimeline {
  return appAtomRegistry.get(timelineAtom(scope));
}

export function writeReviewEditTimeline(scope: string, timeline: DiffEditTimeline) {
  appAtomRegistry.set(timelineAtom(scope), timeline);
  const pending = saveTimers.get(scope);
  if (pending !== undefined) clearTimeout(pending);
  // Typing extends a step on every key; storing once it pauses is enough.
  saveTimers.set(
    scope,
    setTimeout(() => void persist(scope), SAVE_DELAY_MS),
  );
}

const NO_SCOPE_ATOM = Atom.make<DiffEditTimeline>(EMPTY_DIFF_EDIT_TIMELINE).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:review:edit-timeline:none"),
);

/** Whether Undo and Redo have a step in this scope; loads its stored history. */
export function useReviewEditHistory(scope: string | null) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the scope's history from the device's files
  useEffect(() => {
    if (scope !== null) void loadReviewEditTimeline(scope);
  }, [scope]);
  const canUndo = useAtomValue(
    scope === null ? NO_SCOPE_ATOM : timelineAtom(scope),
    (timeline) => timeline.undo.length > 0,
  );
  const canRedo = useAtomValue(
    scope === null ? NO_SCOPE_ATOM : timelineAtom(scope),
    (timeline) => timeline.redo.length > 0,
  );
  return { canUndo, canRedo };
}

// Counts saves made from review edits, so the review re-reads its diff once it is shown again.
const reviewFileWritesAtom = Atom.make(0).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:review:edit-writes"),
);

export function noteReviewFileWritten() {
  appAtomRegistry.update(reviewFileWritesAtom, (count) => count + 1);
}

export function useReviewFileWrites() {
  return useAtomValue(reviewFileWritesAtom);
}
