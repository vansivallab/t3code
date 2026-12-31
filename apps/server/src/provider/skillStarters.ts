import type { ServerProviderSkill } from "@t3tools/contracts/server";
import { THREAD_STARTER_FILE, ThreadStarter } from "@t3tools/contracts/threadStarter";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

const MAX_STARTER_BYTES = 64 * 1024;
const decodeStarter = Schema.decodeUnknownEffect(Schema.fromJsonString(ThreadStarter));

// Provider skills point at SKILL.md, or at the skill's folder; acp:// and similar have no file.
const skillFolder = (path: Path.Path, skillPath: string): string | null => {
  if (!path.isAbsolute(skillPath)) return null;
  return /\.md$/i.test(skillPath) ? path.dirname(skillPath) : skillPath;
};

const readStarter = Effect.fn("readStarter")(function* (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  skill: ServerProviderSkill,
) {
  const folder = skillFolder(path, skill.path);
  if (folder === null) return skill;
  const file = path.join(folder, THREAD_STARTER_FILE);
  const info = yield* fs.stat(file).pipe(Effect.option);
  if (info._tag === "None" || info.value.type !== "File") return skill;
  if (Number(info.value.size) > MAX_STARTER_BYTES) {
    yield* Effect.logWarning("Skipped a thread starter larger than 64 KB.", { file });
    return skill;
  }
  const starter = yield* fs.readFileString(file).pipe(Effect.flatMap(decodeStarter), Effect.option);
  if (starter._tag === "None") {
    // A broken starter hides only the starter; the skill still lists.
    yield* Effect.logWarning("Skipped an invalid thread starter.", { file });
    return skill;
  }
  return { ...skill, starter: starter.value };
});

/** Adds each skill's `t3-starter.json`, when it has a valid one, to a scanned skill list. */
export const attachSkillStarters = Effect.fn("attachSkillStarters")(function* <
  S extends { readonly skills: ReadonlyArray<ServerProviderSkill> },
>(snapshot: S) {
  if (snapshot.skills.length === 0) return snapshot;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const skills = yield* Effect.forEach(snapshot.skills, (skill) => readStarter(fs, path, skill), {
    concurrency: 8,
  });
  return { ...snapshot, skills };
});
