import { useAtomValue } from "@effect/atom-react";
import {
  canPerformPullRequestAction,
  allowedPullRequestMergeMethods,
} from "@t3tools/client-runtime/pull-request-actions";
import {
  appendPullRequestAgentPrompt,
  pullRequestComposerContext,
} from "@t3tools/client-runtime/pull-request-agent-tasks";
import {
  pullRequestBarDeployment,
  resolveThreadPanelPullRequestAction,
  resolveThreadPullRequestBarStatus,
  type ThreadPullRequestBarStatus,
} from "@t3tools/client-runtime/pull-request-bar-status";
import {
  pullRequestChecksRefreshIntervalMs,
  resolvePullRequestDetailChecks,
} from "@t3tools/client-runtime/pull-request-checks";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { resolveThreadCurrentPullRequestLink } from "@t3tools/client-runtime/thread-pull-requests";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PullRequestDetail } from "@t3tools/contracts/pullRequest";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { msg, part, select } from "gt-i18n";
import { useEffect, useMemo, useState } from "react";
import { type StackNavigationProp, useNavigation } from "nitro-ui-navigation";
import { Text, View } from "nitro-ui-renderer";

import { m as mNow, useMessages } from "../../i18n/messages.ts";
import { openUrl, randomUUID } from "../../platform/native.ts";
import type { DetailRoutes } from "../../routes.ts";
import { readComposerDraft } from "../../state/composerDrafts.ts";
import { commandError, forgeEnvironmentsAtom, pullRequests } from "../../state/forge.ts";
import { preferencesAtom } from "../../state/preferences.ts";
import { useReconciledThreadPullRequests } from "../../state/pullRequestObservations.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { addPullRequestContext } from "../../state/reviewComments.ts";
import { serverEnvironment } from "../../state/server.ts";
import { environmentServerConfigsAtom } from "../../state/threadList.ts";
import { environmentProjects } from "../../state/threads.ts";
import { Button, type ButtonTone } from "../../ui/Button.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useSafeArea } from "../../ui/safeArea.ts";
import { type Theme, useTheme } from "../../ui/theme.ts";
import { alert, confirmAction, hideToast, showAlert, showToast } from "../../ui/uikit.ts";
import {
  changeRequestTerm,
  changeRequestTermKind,
  refreshPullRequest,
  usePullRequestAction,
} from "../pull-requests/pullRequestActions.ts";
import { pullRequestTarget, type PullRequestParams } from "../pull-requests/pullRequestDiff.ts";
import { usePullRequestPermissions } from "../pull-requests/pullRequestPermissions.ts";
import {
  MERGE_METHOD_LABELS,
  mergeMethodKind,
  resolveMergeMethod,
  toneColor,
} from "../pull-requests/pullRequestPresentation.ts";
import { queueComposerDraft } from "../thread/Composer.tsx";
import { pullThreadBranch, threadPullRequestRoute, useThreadGit } from "../thread/git/threadGit.ts";

const NO_CHECKS = Atom.make(AsyncResult.initial<null, never>(false));

const STATUS_LABELS = {
  merged: msg("Merged"),
  closed: msg("Closed"),
  conflicts: msg("Merge conflicts"),
  draft: msg("Draft"),
  "checks-failing": msg("Checks failing"),
  "changes-requested": msg("Changes requested"),
  "checks-running": msg("Checks running"),
  "review-required": msg("Review required"),
  "threads-unresolved": msg("Unresolved threads"),
  "mergeability-unknown": msg("Checking mergeability"),
  ready: msg("Ready to merge"),
} as const satisfies Record<ThreadPullRequestBarStatus, string>;

function statusColor(theme: Theme, status: ThreadPullRequestBarStatus): string {
  switch (status) {
    case "ready":
      return toneColor(theme, "success");
    case "merged":
      return toneColor(theme, "merged");
    case "conflicts":
    case "checks-failing":
      return toneColor(theme, "danger");
    case "changes-requested":
    case "checks-running":
    case "threads-unresolved":
      return toneColor(theme, "warning");
    default:
      return toneColor(theme, "muted");
  }
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

function showAddedToComposer() {
  clearTimeout(toastTimer);
  showToast({
    message: `${mNow(msg("Added to the composer"))}\n${mNow(msg("The task is in the composer. Read it over, then send."))}`,
    actionTitle: "",
    onAction: () => {},
    onDismiss: () => clearTimeout(toastTimer),
  });
  toastTimer = setTimeout(hideToast, 4_000);
}

/**
 * web's ThreadPullRequestBar: the thread's current pull request above its review, with its status
 * and the one action it waits on.
 */
export function ThreadPullRequestBar(props: { readonly threadRef: ScopedThreadRef }) {
  const { threadRef } = props;
  const git = useThreadGit(threadRef);
  const supportsLinks = useAtomValue(
    environmentServerConfigsAtom,
    (configs) => configs.get(threadRef.environmentId) !== undefined,
  );
  const links = useReconciledThreadPullRequests(threadRef.environmentId, git.shell?.pullRequests);
  const currentLink = supportsLinks ? resolveThreadCurrentPullRequestLink(links) : null;
  const branchPr = currentLink === null ? (git.status?.pr ?? null) : null;
  const url = currentLink?.url ?? branchPr?.url;
  const number = currentLink?.number ?? branchPr?.number;
  const projectId = git.shell?.projectId;
  // Re-resolved once the projects load, since a branch pull request is matched to one of them.
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const params = useMemo((): PullRequestParams | null => {
    if (projectId === undefined || number === undefined || url === undefined) return null;
    if (currentLink !== null) {
      return {
        environmentId: threadRef.environmentId,
        projectId,
        repository: currentLink.repository,
        number: currentLink.number,
        title: currentLink.snapshot?.title ?? `#${currentLink.number}`,
        ...(currentLink.host === undefined ? {} : { host: currentLink.host }),
      };
    }
    return projects.length === 0
      ? null
      : threadPullRequestRoute({ environmentId: threadRef.environmentId, projectId }, url);
  }, [currentLink, number, projectId, projects, threadRef.environmentId, url]);
  if (number === undefined || url === undefined) return null;
  const fallbackState = currentLink?.snapshot?.state ?? branchPr?.state ?? null;
  return params === null ? (
    <BarRow number={number} url={url} detail={null} open={fallbackState === "open"} />
  ) : (
    <BarWithDetail
      key={JSON.stringify(pullRequestTarget(params))}
      threadRef={threadRef}
      params={params}
      git={git}
      url={url}
      fallbackState={fallbackState}
    />
  );
}

function BarWithDetail(props: {
  readonly threadRef: ScopedThreadRef;
  readonly params: PullRequestParams;
  readonly git: ReturnType<typeof useThreadGit>;
  readonly url: string;
  readonly fallbackState: string | null;
}) {
  const { threadRef, params, git } = props;
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const [target] = useState(() => pullRequestTarget(params));
  const baseDetail = AsyncResult.getOrElse(useAtomValue(pullRequests.detail(target)), () => null);
  const checksSupported = useAtomValue(
    forgeEnvironmentsAtom,
    (environments) =>
      environments.find((candidate) => candidate.environmentId === params.environmentId)
        ?.pullRequestChecks === true,
  );
  const liveChecks = checksSupported && baseDetail !== null;
  const checks = AsyncResult.getOrElse(
    useAtomValue(liveChecks ? pullRequests.checks(target) : NO_CHECKS),
    () => null,
  );
  const detail = useMemo(
    () => resolvePullRequestDetailChecks(baseDetail, checks, true),
    [baseDetail, checks],
  );
  const open = (detail?.state ?? props.fallbackState) === "open";
  const permissions = usePullRequestPermissions(params.environmentId, detail);
  const stateAction = usePullRequestAction(params, detail, permissions);
  const preferredMergeMethod = useAtomValue(preferencesAtom, (p) => p.pullRequestMergeMethod);
  const serverSettings = useAtomValue(
    serverEnvironment.configValueAtom(params.environmentId),
  )?.settings;
  const [merging, setMerging] = useState(false);

  // Checks poll on their own clock while the pull request is open and on screen, as on its page.
  const pollChecks = liveChecks && permissions.connected && open && checks !== null;
  const pollMs = pullRequestChecksRefreshIntervalMs(detail?.checks ?? []);
  useEffect(() => {
    if (!pollChecks) return;
    const checksAtom = pullRequests.checks(target);
    const timer = setInterval(() => appAtomRegistry.refresh(checksAtom), pollMs);
    return () => clearInterval(timer);
  }, [pollChecks, pollMs, target]);

  const action = merging ? "merge" : resolveThreadPanelPullRequestAction(detail);
  const term = changeRequestTermKind(changeRequestTerm(detail?.provider));
  const behind = (git.status?.behindCount ?? 0) > 0 && git.status?.hasUpstream !== false;
  const pullTarget = git.target;
  const canPull = behind && open && git.canWrite && pullTarget !== null && action !== "resolve";

  const handOff = (task: "conflicts" | "feedback") => {
    if (detail === null) return;
    const context = pullRequestComposerContext(
      {
        number: detail.number,
        title: detail.title,
        url: detail.url,
        headBranch: detail.headBranch,
        baseBranch: detail.baseBranch,
        state: detail.state,
        isDraft: detail.isDraft,
      },
      randomUUID(),
    );
    if (!addPullRequestContext(threadRef, context)) {
      alert(
        mNow(msg("Too many context items")),
        mNow(msg("Remove some context from the draft and try again.")),
      );
      return;
    }
    const draft = readComposerDraft(`${threadRef.environmentId}:${threadRef.threadId}`).text;
    queueComposerDraft(
      threadRef,
      appendPullRequestAgentPrompt(
        draft,
        task,
        sourceControlClients.get(detail.provider).changeRequest,
      ),
      "append",
    );
    showAddedToComposer();
  };

  const merge = () => {
    if (detail === null || merging) return;
    if (detail.unresolvedThreadsBlockMerge) {
      alert(mNow(msg("Resolve all threads before merging")), "");
      return;
    }
    const projectDefault = serverSettings
      ? resolveProjectSettings(serverSettings, params.projectId).settings.pullRequestMergeMethod
      : null;
    const method = resolveMergeMethod(detail, null, projectDefault, preferredMergeMethod);
    if (method === undefined) return;
    // The alert merges the head it was opened on.
    const shownHeadSha = detail.headSha;
    const kind = mergeMethodKind(method);
    void confirmAction({
      title: mNow(
        msg`Merge ${select({ term }, { mr: "merge request", cr: "change request", other: "pull request" })}?`,
      ),
      message: mNow(
        msg`Merge #${{ number: detail.number }} into ${{ branch: detail.baseBranch }} using ${select({ kind }, { squash: "squash", merge: "merge", rebase: "rebase", fastForward: "fast-forward", other: part`${{ method: method ?? "" }}` })}.`,
      ),
      actionTitle: mNow(MERGE_METHOD_LABELS[method]),
    }).then(async (confirmed) => {
      if (!confirmed) return;
      setMerging(true);
      const result = await runAtomCommand(
        appAtomRegistry,
        pullRequests.runAction,
        {
          ...target,
          input: {
            ...target.input,
            action: "merge",
            ...(shownHeadSha ? { expectedHeadSha: shownHeadSha } : {}),
            // The host is re-read right before merging; a method it no longer allows refuses.
            resolveMergeMethod: (fresh: PullRequestDetail) => {
              if (
                !canPerformPullRequestAction(fresh, "merge") ||
                !allowedPullRequestMergeMethods(fresh).includes(method)
              )
                throw new Error(
                  mNow(
                    msg`The ${select({ term }, { mr: "merge request", cr: "change request", other: "pull request" })} changed. Refresh before merging.`,
                  ),
                );
              return method;
            },
          },
        },
        { reportFailure: false },
      );
      setMerging(false);
      refreshPullRequest(params);
      git.refreshStatusQuery();
      const failure = commandError(result);
      if (failure !== null)
        void showAlert(mNow(msg("Couldn't complete the merge action")), failure);
    });
  };

  // Conflicts come first; otherwise the branch should hold what is on the remote before anything else.
  const pulling = git.operationLabel !== null;
  const button: {
    readonly label: string;
    readonly tone: ButtonTone;
    readonly disabled: boolean;
    readonly onPress: () => void;
  } | null =
    canPull && pullTarget !== null
      ? {
          label: pulling ? m(msg("Pulling...")) : m(msg({ context: "verb, git pull" })`Pull`),
          tone: "secondary",
          disabled: pulling,
          onPress: () => void pullThreadBranch(pullTarget),
        }
      : action === "resolve"
        ? {
            label: m(msg({ context: "verb, resolves merge conflicts" })`Fix conflicts`),
            tone: "danger",
            disabled: false,
            onPress: () => handOff("conflicts"),
          }
        : action === "fix"
          ? {
              label: m(msg({ context: "verb, fixes failing CI checks" })`Fix CI`),
              tone: "danger",
              disabled: false,
              onPress: () => handOff("feedback"),
            }
          : action === "ready"
            ? {
                label: stateAction.busy
                  ? m(msg("Marking..."))
                  : m(msg({ context: "verb, marks a draft pull request ready for review" })`Ready`),
                tone: "secondary",
                disabled: stateAction.busy || !permissions.canWrite,
                onPress: () => void stateAction.perform("ready"),
              }
            : action === "merge"
              ? {
                  label: merging
                    ? m(msg("Merging..."))
                    : m(msg({ context: "verb, merges a pull request" })`Merge`),
                  tone: "primary",
                  disabled: merging || !permissions.canWrite,
                  onPress: merge,
                }
              : null;

  return (
    <BarRow
      number={params.number}
      url={detail?.url ?? props.url}
      detail={detail}
      open={open}
      button={button}
      onOpen={() => navigation.push("PullRequest", params)}
    />
  );
}

function BarRow(props: {
  readonly number: number;
  readonly url: string;
  readonly detail: PullRequestDetail | null;
  readonly open: boolean;
  readonly button?: {
    readonly label: string;
    readonly tone: ButtonTone;
    readonly disabled: boolean;
    readonly onPress: () => void;
  } | null;
  readonly onOpen?: () => void;
}) {
  const m = useMessages();
  const theme = useTheme();
  const insets = useSafeArea("top");
  const status = resolveThreadPullRequestBarStatus(props.detail);
  const deployment = props.open ? pullRequestBarDeployment(props.detail) : undefined;
  const { number, url } = props;
  return (
    <View layout={{ paddingTop: insets.top }}>
      <View
        layout={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          minHeight: 52,
          paddingLeft: 16,
          paddingRight: 12,
          paddingTop: 6,
          paddingBottom: 6,
        }}
      >
        <View
          layout={{ flexDirection: "row", alignItems: "center", height: 32, borderWidth: 1 }}
          style={{ borderColor: theme.border, cornerRadius: 8 }}
        >
          <Pressable
            onPress={props.onOpen ?? (() => openUrl(url))}
            layout={{ height: 30, justifyContent: "center", paddingLeft: 8, paddingRight: 6 }}
          >
            <Text fontSize={14} fontWeight="semibold" color={theme.foreground}>
              {`#${number}`}
            </Text>
          </Pressable>
          <View layout={{ width: 1, height: 30 }} style={{ background: theme.border }} />
          <Pressable
            onPress={() => openUrl(url)}
            accessibilityTitle={m(msg`Open #${{ number }} on the code host`)}
            layout={{ height: 30, width: 30, alignItems: "center", justifyContent: "center" }}
          >
            <Icon name="arrow.up.right" size={13} color={theme.secondary} />
          </Pressable>
        </View>
        {deployment ? (
          <Pressable
            onPress={() => openUrl(deployment.url)}
            accessibilityTitle={m(
              msg`Open the ${{ environment: deployment.environment }} deployment`,
            )}
            layout={{
              height: 32,
              width: 32,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 1,
            }}
            style={{ borderColor: theme.border, cornerRadius: 8 }}
          >
            <Icon
              name="globe"
              size={15}
              color={deployment.state === "pending" ? theme.warningForeground : theme.secondary}
            />
          </Pressable>
        ) : null}
        <Text
          fontSize={14}
          fontWeight="medium"
          color={status === null ? theme.secondary : statusColor(theme, status)}
          numberOfLines={1}
          layout={{ flex: 1 }}
        >
          {status === null ? "" : m(STATUS_LABELS[status])}
        </Text>
        {props.button ? (
          <Button
            label={props.button.label}
            tone={props.button.tone}
            disabled={props.button.disabled}
            compact
            onPress={props.button.onPress}
          />
        ) : null}
      </View>
      <View layout={{ height: 1 }} style={{ background: theme.separator }} />
    </View>
  );
}
