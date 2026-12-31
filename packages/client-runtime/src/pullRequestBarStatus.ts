import type {
  PullRequestCheck,
  PullRequestDeployment,
  PullRequestDetail,
} from "@t3tools/contracts/pullRequest";

import {
  canPerformPullRequestAction,
  type PullRequestActionSubject,
} from "./pullRequestActions.ts";

export function isPullRequestConflicting(
  detail: Pick<PullRequestDetail, "state" | "mergeability"> | null,
): boolean {
  return detail?.state === "open" && detail.mergeability === "conflicting";
}

export type PullRequestChecksState = "none" | "pending" | "failing" | "passing";

export function classifyPullRequestChecks(
  checks: ReadonlyArray<PullRequestCheck>,
): PullRequestChecksState {
  if (checks.length === 0) return "none";
  if (checks.some((check) => check.status === "failure" || check.status === "cancelled")) {
    return "failing";
  }
  if (checks.some((check) => check.status === "pending" || check.status === "action-required")) {
    return "pending";
  }
  return "passing";
}

export type ThreadPanelPullRequestAction = "resolve" | "ready" | "fix" | "merge";

/** The one next step a thread's pull request offers: fix conflicts or CI, mark ready, or merge. */
export function resolveThreadPanelPullRequestAction(
  detail: (PullRequestActionSubject & Pick<PullRequestDetail, "checks">) | null,
): ThreadPanelPullRequestAction | null {
  if (detail === null || detail.state !== "open") return null;
  if (isPullRequestConflicting(detail)) return "resolve";
  if (detail.isDraft) {
    return canPerformPullRequestAction(detail, "ready") ? "ready" : null;
  }
  const checks = classifyPullRequestChecks(detail.checks);
  if (checks === "failing") return "fix";
  if (checks === "pending") return null;
  return canPerformPullRequestAction(detail, "merge") ? "merge" : null;
}

export type ThreadPullRequestBarStatus =
  | "merged"
  | "closed"
  | "conflicts"
  | "draft"
  | "checks-failing"
  | "changes-requested"
  | "checks-running"
  | "review-required"
  | "threads-unresolved"
  | "mergeability-unknown"
  | "ready";

/** What a thread's pull request waits on, most pressing first; null while it says nothing yet. */
export function resolveThreadPullRequestBarStatus(
  detail: Pick<
    PullRequestDetail,
    | "state"
    | "isDraft"
    | "mergeability"
    | "checks"
    | "reviewDecision"
    | "unresolvedThreadsBlockMerge"
  > | null,
): ThreadPullRequestBarStatus | null {
  if (detail === null) return null;
  if (detail.state === "merged") return "merged";
  if (detail.state !== "open") return "closed";
  if (isPullRequestConflicting(detail)) return "conflicts";
  if (detail.isDraft) return "draft";
  const checks = classifyPullRequestChecks(detail.checks);
  if (checks === "failing") return "checks-failing";
  if (detail.reviewDecision === "changes-requested") return "changes-requested";
  if (checks === "pending") return "checks-running";
  if (detail.reviewDecision === "review-required") return "review-required";
  if (detail.unresolvedThreadsBlockMerge) return "threads-unresolved";
  // The host is still working out whether the branch merges cleanly, as it does after a push.
  if (detail.mergeability !== "mergeable") return "mergeability-unknown";
  return "ready";
}

/** An open pull request's live build, such as a review app; one still deploying shows too. */
export function pullRequestBarDeployment(
  detail: Pick<PullRequestDetail, "state" | "deployments"> | null,
): PullRequestDeployment | undefined {
  if (detail?.state !== "open") return undefined;
  return (
    detail.deployments?.find((candidate) => candidate.state === "active") ??
    detail.deployments?.find((candidate) => candidate.state === "pending")
  );
}
