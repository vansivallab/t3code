import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

const singleLine = (max: number) =>
  TrimmedNonEmptyString.check(
    Schema.isMaxLength(max),
    Schema.makeFilter((value) => (/[\p{Cc}]/u.test(value) ? "Must be a single line." : true)),
  );

const FieldId = TrimmedNonEmptyString.check(
  Schema.isMaxLength(40),
  Schema.isPattern(/^[a-zA-Z][a-zA-Z0-9_]*$/),
);

export const ThreadStarterChoice = Schema.Struct({
  value: singleLine(40),
  label: singleLine(40),
});
export type ThreadStarterChoice = typeof ThreadStarterChoice.Type;

/**
 * One input above the composer. `thread` picks an existing thread whose label badge matches
 * `threadBadge`; `hidden` picks the first match without showing the field.
 */
export const ThreadStarterField = Schema.Struct({
  id: FieldId,
  label: singleLine(40),
  type: Schema.Literals(["text", "choice", "thread"]),
  required: Schema.optional(Schema.Boolean),
  placeholder: Schema.optional(singleLine(80)),
  default: Schema.optional(singleLine(200)),
  options: Schema.optional(Schema.Array(ThreadStarterChoice).check(Schema.isMaxLength(8))),
  threadBadge: Schema.optional(singleLine(12)),
  sameProject: Schema.optional(Schema.Boolean),
  emptyLabel: Schema.optional(singleLine(40)),
  hidden: Schema.optional(Schema.Boolean),
});
export type ThreadStarterField = typeof ThreadStarterField.Type;

/**
 * A role a user can start from New thread, declared by a skill in `t3-starter.json` next to its
 * `SKILL.md`. `message` and `title` are templates over the field ids plus `request`, `project`,
 * `projectPath` and `baseBranch`; `{{threadId:<field>}}` is the id of a `thread` field's pick.
 */
export const ThreadStarter = Schema.Struct({
  version: Schema.Literal(1),
  label: singleLine(40),
  description: Schema.optional(singleLine(120)),
  badge: Schema.optional(singleLine(12)),
  workspace: Schema.Literals(["project", "worktree"]),
  title: Schema.optional(singleLine(200)),
  group: Schema.optional(Schema.Literals(["lead", "none"])),
  fields: Schema.Array(ThreadStarterField).check(Schema.isMaxLength(8)),
  /** A `thread` field: when it has a pick, the message goes to that thread instead of a new one. */
  routeVia: Schema.optional(FieldId),
  message: TrimmedNonEmptyString.check(Schema.isMaxLength(20_000)),
  /** The message sent through `routeVia`, when it differs from a new thread's brief. */
  routeMessage: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(20_000))),
}).check(
  Schema.makeFilter((starter) => {
    const ids = starter.fields.map((field) => field.id);
    if (new Set(ids).size !== ids.length) return "Field ids must be unique.";
    if (ids.some((id) => ["request", "project", "projectPath", "baseBranch"].includes(id))) {
      return "request, project, projectPath and baseBranch are reserved field ids.";
    }
    for (const field of starter.fields) {
      if (field.type === "choice" && (field.options?.length ?? 0) === 0) {
        return `Choice field ${field.id} needs options.`;
      }
      if (field.type === "thread" && field.threadBadge === undefined) {
        return `Thread field ${field.id} needs threadBadge.`;
      }
    }
    if (
      starter.routeVia !== undefined &&
      !starter.fields.some((field) => field.id === starter.routeVia && field.type === "thread")
    ) {
      return "routeVia must name a thread field.";
    }
    return true;
  }),
);
export type ThreadStarter = typeof ThreadStarter.Type;

/**
 * A starter as a client reads it from a server. A newer server may send one this client cannot
 * read (a later version or field type); that starter is dropped, never the skill list it sits in.
 */
export const StoredThreadStarter = Schema.UndefinedOr(ThreadStarter).pipe(
  Schema.catchDecoding(() => Effect.succeedSome(undefined)),
);

/** The sidecar file a skill uses to declare a starter. */
export const THREAD_STARTER_FILE = "t3-starter.json";
