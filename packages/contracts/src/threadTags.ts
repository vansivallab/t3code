import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

/** Tags match by exact spelling and case after trimming. */
export const ThreadTag = TrimmedNonEmptyString.check(
  Schema.isMaxLength(64),
  Schema.makeFilter((value) =>
    /[\p{Cc}]/u.test(value) ? "A thread tag must be a single line of text." : true,
  ),
);
export type ThreadTag = typeof ThreadTag.Type;

/** Tags read back from storage or a peer. Lenient so a later tag rule never fails a whole thread. */
export const StoredThreadTags = Schema.Array(Schema.String).pipe(
  Schema.catchDecoding(() => Effect.succeedSome([])),
);

const singleLine = (max: number) =>
  TrimmedNonEmptyString.check(
    Schema.isMaxLength(max),
    Schema.makeFilter((value) =>
      /[\p{Cc}]/u.test(value) ? "A thread label must be a single line of text." : true,
    ),
  );

/** A short role chip and status line an agent shows on its own sidebar row, such as `PM` and `2 of 4 merged`. */
export const ThreadLabel = Schema.Struct({
  badge: Schema.optional(singleLine(12)),
  text: Schema.optional(singleLine(80)),
});
export type ThreadLabel = typeof ThreadLabel.Type;

/** A label read back from storage or a peer. Lenient so a later label rule never fails a whole thread. */
export const StoredThreadLabel = Schema.NullOr(ThreadLabel).pipe(
  Schema.catchDecoding(() => Effect.succeedSome(null)),
);

export const sameThreadLabel = (
  a: ThreadLabel | null | undefined,
  b: ThreadLabel | null | undefined,
) => (a?.badge ?? null) === (b?.badge ?? null) && (a?.text ?? null) === (b?.text ?? null);
