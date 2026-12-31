import { useAtomValue } from "@effect/atom-react";
import type { ThreadCheckpointSummary } from "@t3tools/client-runtime/state/thread-checkpoints";
import { turnChanges, turnHasChanges } from "@t3tools/client-runtime/state/thread-repositories";
import type { MessageId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { msg, part, plural } from "gt-i18n";
import { memo, useMemo } from "react";
import { type StackNavigationProp, useNavigation } from "nitro-ui-navigation";
import { Text } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { environmentThreadDetails } from "../../state/threads.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";
import { DiffStats } from "../pull-requests/PullRequestUI.tsx";

const BUTTON_LAYOUT = {
  height: 30,
  paddingLeft: 6,
  paddingRight: 6,
  flexDirection: "row",
  alignItems: "center",
  gap: 6,
} as const;

interface TurnChangesStat {
  readonly turnCount: number;
  readonly count: number;
  readonly additions: number;
  readonly deletions: number;
}

/**
 * The changes of the turn `messageId` ended, kept by content: summaries are rebuilt whenever any
 * turn's checkpoint lands, and a new object here would re-render every reply's button.
 */
function makeTurnChangesSelector(messageId: MessageId) {
  let last: TurnChangesStat | null = null;
  return (summaries: ReadonlyArray<ThreadCheckpointSummary>): TurnChangesStat | null => {
    const summary = summaries.find((item) => item.assistantMessageId === messageId);
    if (summary === undefined || !turnHasChanges(summary)) return (last = null);
    const { totals } = turnChanges(summary);
    if (
      last?.turnCount === summary.checkpointTurnCount &&
      last.count === totals.count &&
      last.additions === totals.additions &&
      last.deletions === totals.deletions
    ) {
      return last;
    }
    return (last = { turnCount: summary.checkpointTurnCount, ...totals });
  };
}

/** Web's TurnChangesButton: what a reply's turn changed, opening the review on that turn. */
export const TurnChangesButton = memo(function TurnChangesButton(props: {
  /** The thread whose turn this is: inherited history (a side chat's parent) names its source. */
  readonly diffRef: ScopedThreadRef;
  readonly messageId: MessageId;
}) {
  const { diffRef, messageId } = props;
  const theme = useTheme();
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const select = useMemo(() => makeTurnChangesSelector(messageId), [messageId]);
  const changes = useAtomValue(environmentThreadDetails.checkpointSummariesAtom(diffRef), select);
  if (changes === null) return null;
  const { count } = changes;
  return (
    <Pressable
      onPress={() => navigation.push("ThreadReview", { ...diffRef, turnCount: changes.turnCount })}
      accessibilityTitle={m(msg("Show the changes from this turn"))}
      layout={BUTTON_LAYOUT}
    >
      <Icon name="plusminus" size={13} color={theme.iconSubtle} />
      <Text fontSize={12} fontWeight="medium" color={theme.secondary}>
        {m(
          msg`${plural({ count }, { one: part`${{ count }} file`, other: part`${{ count }} files` })}`,
        )}
      </Text>
      <DiffStats additions={changes.additions} deletions={changes.deletions} />
    </Pressable>
  );
});
