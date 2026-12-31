import { useAtomValue } from "@effect/atom-react";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import {
  allowedPullRequestMergeMethods,
  canPerformPullRequestAction,
} from "@t3tools/client-runtime/pull-request-actions";
import {
  pullRequestBarDeployment,
  resolveThreadPanelPullRequestAction,
  resolveThreadPullRequestBarStatus,
} from "@t3tools/client-runtime/pull-request-bar-status";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { VcsStatusResult } from "@t3tools/contracts/git";
import type { PullRequestDetail } from "@t3tools/contracts/pullRequest";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { part, select, useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { Button } from "../../components/ui/Button";
import { ContentBand } from "../../components/ui/ContentBand";
import * as Dialog from "../../components/ui/Dialog";
import { changeRequestTermKind } from "../../lib/changeRequestTerm";
import { cn } from "../../lib/cn";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { nativePullRequestDestination } from "../../lib/pullRequestNavigation";
import { useNavigateToPullRequest } from "../../native/useOpenPullRequest";
import { useEnvironmentServerConfig, useProjects, useQuietThreadShell } from "../../state/entities";
import { mobilePreferencesAtom } from "../../state/preferences";
import { composerPullRequests } from "../../state/pull-requests";
import { useEnvironmentQuery } from "../../state/query";
import { environmentServerConfigsAtom } from "../../state/server";
import { presentThreadPr, type ThreadPrPresentation } from "../../state/thread-pr-presentation";
import { useAtomCommand } from "../../state/use-atom-command";
import { useSelectedThreadGitActions } from "../../state/use-selected-thread-git-actions";
import { useThreadPr } from "../../state/use-thread-pr";
import { vcsEnvironment } from "../../state/vcs";
import {
  MERGE_METHODS,
  mergeMethodKind,
  resolveMergeMethod,
} from "../pull-requests/pullRequestActions";
import { usePullRequestAction } from "../pull-requests/usePullRequestAction";
import { usePullRequestAgentActions } from "../pull-requests/usePullRequestAgentActions";
import { pullRequestTarget, type PullRequestParams } from "../pull-requests/usePullRequestDiff";
import { usePullRequestLiveChecks } from "../pull-requests/usePullRequestLiveChecks";
import { usePullRequestPermissions } from "../pull-requests/usePullRequestPermissions";

// Same rule as web's `resolveThreadPanelPullRequestAction`; belongs in client-runtime with the bar status.

interface ReviewPullRequest {
  readonly params: PullRequestParams;
  readonly presentation: ThreadPrPresentation;
  readonly projectId: string;
  readonly gitStatus: VcsStatusResult | null;
}

/** The thread's current pull request, found the way its badge opens it, or null without one. */
export function useReviewPullRequest(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly cwd: string | null;
}): ReviewPullRequest | null {
  const m = useMessages();
  // Quiet, so a streaming thread does not redraw the review it sits in.
  const thread = useQuietThreadShell({
    environmentId: input.environmentId,
    threadId: input.threadId,
  });
  const projects = useProjects();
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
  const statusQuery = useEnvironmentQuery(
    input.cwd === null
      ? null
      : vcsEnvironment.status({ environmentId: input.environmentId, input: { cwd: input.cwd } }),
  );
  const gitStatus = statusQuery.data ?? null;
  const threadPr = useThreadPr(thread);
  // As on web, the branch's own pull request stands in when the thread links none.
  const presentation =
    threadPr ??
    (gitStatus?.pr ? presentThreadPr(gitStatus.pr, gitStatus.sourceControlProvider, m) : null);
  if (thread === null || presentation === null) return null;
  const destination = nativePullRequestDestination(
    presentation.url,
    { environmentId: String(input.environmentId), projectId: String(thread.projectId) },
    projects,
    (environmentId) => serverConfigs.has(environmentId),
  );
  if (destination === null) return null;
  return {
    params: destination,
    presentation,
    projectId: String(thread.projectId),
    gitStatus,
  };
}

const STATUS_TONES = {
  success: "text-adaptive-emerald-600-400",
  destructive: "text-danger-foreground",
  warning: "text-warning-foreground",
  muted: "text-foreground-muted",
  merged: "text-adaptive-violet-600-400",
} as const;

export function ReviewPullRequestBar(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly pullRequest: ReviewPullRequest;
}) {
  const gt = useGT();
  const m = useMessages();
  const { params, presentation, gitStatus } = props.pullRequest;
  const target = pullRequestTarget(params);
  const detailQuery = useEnvironmentQuery(composerPullRequests.detail(target));
  const detail = usePullRequestLiveChecks(params, detailQuery.data ?? null);
  const permissions = usePullRequestPermissions(params, detail);
  const stateAction = usePullRequestAction(params, detail);
  const agent = usePullRequestAgentActions(params, detail);
  const navigateToPullRequest = useNavigateToPullRequest();
  const gitActions = useSelectedThreadGitActions();
  const preferences = useAtomValue(mobilePreferencesAtom);
  const serverSettings = useEnvironmentServerConfig(target.environmentId)?.settings;
  const runAction = useAtomCommand(composerPullRequests.runAction, { reportFailure: false });
  const [pulling, setPulling] = useState(false);
  const [merging, setMerging] = useState(false);

  const terminology = sourceControlClients.get(detail?.provider).changeRequest;
  const number = detail?.number ?? presentation.number;
  const url = detail?.url ?? presentation.url;
  const open = (detail?.state ?? presentation.state) === "open";
  const barStatus = resolveThreadPullRequestBarStatus(detail);
  const deployment = pullRequestBarDeployment(detail);
  const rowAction = resolveThreadPanelPullRequestAction(detail);
  const behind = (gitStatus?.behindCount ?? 0) > 0 && gitStatus?.hasUpstream !== false;
  const canPull = behind && open && rowAction !== "resolve" && gitActions.canWriteSourceControl;

  const statusText =
    barStatus === null
      ? null
      : {
          merged: { label: gt`Merged`, tone: STATUS_TONES.merged },
          closed: { label: gt`Closed`, tone: STATUS_TONES.muted },
          conflicts: { label: gt`Merge conflicts`, tone: STATUS_TONES.destructive },
          draft: { label: gt`Draft`, tone: STATUS_TONES.muted },
          "checks-failing": { label: gt`Checks failing`, tone: STATUS_TONES.destructive },
          "changes-requested": { label: gt`Changes requested`, tone: STATUS_TONES.warning },
          "checks-running": { label: gt`Checks running`, tone: STATUS_TONES.warning },
          "review-required": { label: gt`Review required`, tone: STATUS_TONES.muted },
          "threads-unresolved": { label: gt`Unresolved threads`, tone: STATUS_TONES.warning },
          "mergeability-unknown": { label: gt`Checking mergeability`, tone: STATUS_TONES.muted },
          ready: { label: gt`Ready to merge`, tone: STATUS_TONES.success },
        }[barStatus];

  const mergeMethod =
    detail === null
      ? undefined
      : resolveMergeMethod(
          detail,
          null,
          serverSettings
            ? resolveProjectSettings(serverSettings, target.input.projectId).settings
                .pullRequestMergeMethod
            : null,
          AsyncResult.isSuccess(preferences) ? preferences.value.pullRequestMergeMethod : undefined,
        );

  // The helper writes into this thread's draft when the thread is linked to the pull request.
  const startAgentTask = (task: "feedback" | "conflicts") => {
    const linked = agent.threads.some((thread) => thread.id === String(props.threadId));
    agent.start(task, linked ? String(props.threadId) : undefined);
  };

  const merge = async (pr: PullRequestDetail, method: NonNullable<typeof mergeMethod>) => {
    if (merging) return;
    setMerging(true);
    const shownHeadSha = pr.headSha;
    const response = await runAction({
      ...target,
      input: {
        ...target.input,
        action: "merge",
        ...(shownHeadSha ? { expectedHeadSha: shownHeadSha } : {}),
        resolveMergeMethod: (fresh) => {
          if (
            !canPerformPullRequestAction(fresh, "merge") ||
            !allowedPullRequestMergeMethods(fresh).includes(method)
          )
            throw new Error(
              gt`The ${select(
                { term: changeRequestTermKind(terminology) },
                {
                  mr: "merge request",
                  cr: "change request",
                  other: "pull request",
                },
              )} changed. Refresh before merging.`,
            );
          return method;
        },
      },
    });
    setMerging(false);
    if (AsyncResult.isFailure(response)) {
      detailQuery.refresh();
      const cause = squashAtomCommandFailure(response);
      Dialog.alert(
        gt`Couldn't complete the merge action`,
        cause instanceof Error ? (errorDisplayMessage(cause, m) ?? cause.message) : gt`Try again.`,
      );
    }
  };

  const confirmMerge = () => {
    if (detail === null || mergeMethod === undefined) return;
    const pr = detail;
    const method = mergeMethod;
    Dialog.alert(
      gt`Merge ${select(
        { term: changeRequestTermKind(terminology) },
        {
          mr: "merge request",
          cr: "change request",
          other: "pull request",
        },
      )}?`,
      gt`Merge #${{ number: pr.number }} into ${{ branch: pr.baseBranch }} using ${select(
        { kind: mergeMethodKind(method) },
        {
          squash: "squash",
          merge: "merge",
          rebase: "rebase",
          fastForward: "fast-forward",
          other: part`${{ method }}`,
        },
      )}.`,
      [
        { text: gt`Cancel`, style: "cancel" },
        { text: m(MERGE_METHODS[method].title), onPress: () => void merge(pr, method) },
      ],
    );
  };

  const mergeBlockedReason =
    rowAction === "merge" && detail?.unresolvedThreadsBlockMerge
      ? gt`Resolve all threads before merging`
      : null;
  const action = canPull
    ? {
        label: pulling ? gt`Pulling...` : gt({ context: "verb, git pull" })`Pull`,
        tone: "secondary" as const,
        disabled: pulling,
        onPress: () => {
          setPulling(true);
          void gitActions.onPullSelectedThreadBranch().finally(() => setPulling(false));
        },
      }
    : rowAction === "resolve"
      ? {
          label: gt({ context: "verb, resolves merge conflicts" })`Fix conflicts`,
          tone: "danger" as const,
          disabled: agent.disabled || !agent.canAsk,
          onPress: () => startAgentTask("conflicts"),
        }
      : rowAction === "fix"
        ? {
            label: gt({ context: "verb, fixes failing CI checks" })`Fix CI`,
            tone: "danger" as const,
            disabled: agent.disabled || !agent.canAsk,
            onPress: () => startAgentTask("feedback"),
          }
        : rowAction === "ready" && (stateAction.busy || stateAction.available("ready"))
          ? {
              label: stateAction.busy
                ? gt`Marking...`
                : gt({ context: "verb, marks a draft pull request ready for review" })`Ready`,
              tone: "secondary" as const,
              disabled: stateAction.busy,
              onPress: () => void stateAction.perform("ready"),
            }
          : rowAction === "merge" && permissions.canWrite && mergeMethod !== undefined
            ? {
                label: merging
                  ? gt`Merging...`
                  : gt({ context: "verb, merges a pull request" })`Merge`,
                tone: "primary" as const,
                disabled: merging,
                blocked: mergeBlockedReason,
                onPress:
                  mergeBlockedReason === null
                    ? confirmMerge
                    : () => Dialog.alert(mergeBlockedReason),
              }
            : null;

  const openInApp = () =>
    void navigateToPullRequest(url, {
      environmentId: String(props.environmentId),
      projectId: props.pullRequest.projectId,
    });

  return (
    <ContentBand>
      <View className="flex-row items-center gap-2">
        <View className="flex-row items-center rounded-lg border border-border">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Open ${{ label: presentation.accessibilityLabel }}`}
            hitSlop={6}
            className="h-8 justify-center rounded-l-lg px-2.5 active:opacity-70"
            onPress={openInApp}
          >
            <Text className="text-xs font-t3-bold text-foreground">#{number}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={gt`Open #${{ number }} on the code host`}
            hitSlop={6}
            className="h-8 justify-center border-l border-border px-2 active:opacity-70"
            onPress={() => void tryOpenExternalUrl(url, "pull-request")}
          >
            <SymbolView name="arrow.up.right" size={13} tintColorClassName="accent-icon-muted" />
          </Pressable>
        </View>
        {deployment ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={
              deployment.state === "pending"
                ? gt`${{ environment: deployment.environment }} is deploying; this opens the last build`
                : gt`Open the ${{ environment: deployment.environment }} deployment`
            }
            hitSlop={6}
            className="h-8 w-8 items-center justify-center rounded-lg border border-border active:opacity-70"
            onPress={() => void tryOpenExternalUrl(deployment.url, "pull-request")}
          >
            <SymbolView
              name="server.rack"
              size={13}
              tintColorClassName={
                deployment.state === "pending" ? "accent-warning-foreground" : "accent-icon-muted"
              }
            />
          </Pressable>
        ) : null}
        <View className="min-w-0 flex-1">
          {statusText ? (
            <Text className={cn("text-xs font-t3-medium", statusText.tone)} numberOfLines={1}>
              {statusText.label}
            </Text>
          ) : null}
        </View>
        {action ? (
          <View className={"blocked" in action && action.blocked ? "opacity-50" : undefined}>
            <Button
              size="compact"
              tone={action.tone}
              label={action.label}
              accessibilityHint={("blocked" in action ? action.blocked : null) ?? undefined}
              disabled={action.disabled}
              onPress={action.onPress}
            />
          </View>
        ) : null}
      </View>
    </ContentBand>
  );
}
