import type { ServerProviderSkill } from "@t3tools/contracts/server";
import type { ThreadStarter, ThreadStarterField } from "@t3tools/contracts/threadStarter";
import type { ThreadLabel } from "@t3tools/contracts/threadTags";

/** A role New thread can start, and the skill that declared it. */
export interface ThreadStarterOption {
  readonly skillName: string;
  readonly starter: ThreadStarter;
}

/** One starter per skill name across providers, enabled skills only, in label order. */
export function threadStarterOptions(
  skillLists: ReadonlyArray<ReadonlyArray<ServerProviderSkill>>,
): ReadonlyArray<ThreadStarterOption> {
  const byName = new Map<string, ThreadStarterOption>();
  for (const skills of skillLists) {
    for (const skill of skills) {
      if (!skill.enabled || skill.starter === undefined || byName.has(skill.name)) continue;
      byName.set(skill.name, { skillName: skill.name, starter: skill.starter });
    }
  }
  return [...byName.values()].sort((a, b) => a.starter.label.localeCompare(b.starter.label));
}

/** The facts about a thread a `thread` field can pick from. */
export interface ThreadStarterCandidate {
  readonly threadId: string;
  readonly title: string;
  readonly projectId: string | null;
  readonly label?: ThreadLabel | null;
  readonly archived?: boolean;
}

/** Candidates from the threads a client already lists. */
export function threadStarterCandidates(
  threads: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly projectId: string | null;
    readonly label?: ThreadLabel | null;
    readonly archivedAt?: string | null;
  }>,
): ReadonlyArray<ThreadStarterCandidate> {
  return threads.map((thread) => ({
    threadId: thread.id,
    title: thread.title,
    projectId: thread.projectId,
    label: thread.label ?? null,
    archived: thread.archivedAt != null,
  }));
}

/** Live threads whose label badge matches, such as the dispatcher New thread can open. */
export function threadsWithBadge(
  candidates: ReadonlyArray<ThreadStarterCandidate>,
  badge: string,
): ReadonlyArray<ThreadStarterCandidate> {
  const wanted = badge.toLowerCase();
  return candidates.filter(
    (candidate) => candidate.archived !== true && candidate.label?.badge?.toLowerCase() === wanted,
  );
}

/** Threads a `thread` field offers: same badge, not archived, and the draft's project if asked. */
export function threadStarterChoices(
  field: ThreadStarterField,
  candidates: ReadonlyArray<ThreadStarterCandidate>,
  projectId: string | null,
): ReadonlyArray<ThreadStarterCandidate> {
  if (field.type !== "thread" || field.threadBadge === undefined) return [];
  const badge = field.threadBadge.toLowerCase();
  return candidates.filter(
    (candidate) =>
      candidate.archived !== true &&
      candidate.label?.badge?.toLowerCase() === badge &&
      (field.sameProject !== true || candidate.projectId === projectId),
  );
}

/** Field id to value. A `thread` field's value is the picked thread id, or "" for none. */
export type ThreadStarterValues = Readonly<Record<string, string>>;

/** Starting values: each field's default, and the first match for hidden `thread` fields. */
export function threadStarterDefaults(
  starter: ThreadStarter,
  candidates: ReadonlyArray<ThreadStarterCandidate>,
  projectId: string | null,
): ThreadStarterValues {
  const values: Record<string, string> = {};
  for (const field of starter.fields) {
    if (field.type === "thread") {
      values[field.id] = field.hidden
        ? (threadStarterChoices(field, candidates, projectId)[0]?.threadId ?? "")
        : "";
    } else if (field.type === "choice") {
      values[field.id] = field.default ?? field.options?.[0]?.value ?? "";
    } else {
      values[field.id] = field.default ?? "";
    }
  }
  return values;
}

/**
 * Ids of visible required fields that are still empty, after clearing `thread` picks that are no
 * longer valid choices. The request itself is always required.
 */
export function missingThreadStarterFields(
  starter: ThreadStarter,
  values: ThreadStarterValues,
  candidates: ReadonlyArray<ThreadStarterCandidate>,
  projectId: string | null,
): ReadonlyArray<string> {
  values = validThreadStarterValues(starter, values, candidates, projectId);
  return starter.fields
    .filter((field) => field.required === true && field.hidden !== true)
    .filter((field) => (values[field.id] ?? "").trim() === "")
    .map((field) => field.id);
}

export interface ThreadStarterContext {
  /** The composer text. */
  readonly request: string;
  readonly project: string;
  readonly projectPath: string;
  readonly baseBranch: string | null;
  /** The draft's project, for `sameProject` thread fields. */
  readonly projectId: string | null;
  /** The threads `thread` fields pick from; a pick no longer among them counts as none. */
  readonly candidates: ReadonlyArray<ThreadStarterCandidate>;
}

/**
 * Clears picks that are no longer valid: a `thread` pick that is archived, gone, or in another
 * project, and a `choice` value the starter no longer offers.
 */
function validThreadStarterValues(
  starter: ThreadStarter,
  values: ThreadStarterValues,
  candidates: ReadonlyArray<ThreadStarterCandidate>,
  projectId: string | null,
): ThreadStarterValues {
  const checked: Record<string, string> = { ...values };
  for (const field of starter.fields) {
    const picked = checked[field.id] ?? "";
    if (picked === "") continue;
    // A choice saved before the skill changed its options counts as none.
    if (field.type === "choice") {
      if (!field.options?.some((option) => option.value === picked)) checked[field.id] = "";
      continue;
    }
    if (field.type !== "thread") continue;
    const valid = threadStarterChoices(field, candidates, projectId).some(
      (choice) => choice.threadId === picked,
    );
    if (!valid) checked[field.id] = "";
  }
  return checked;
}

const PLACEHOLDER = /\{\{\s*(threadId:)?([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g;

/**
 * Fills `{{field}}`, `{{threadId:field}}`, `{{request}}`, `{{project}}`, `{{projectPath}}` and
 * `{{baseBranch}}` in one pass, so a value that contains braces is never expanded again.
 */
export function renderThreadStarterTemplate(
  template: string,
  starter: ThreadStarter,
  values: ThreadStarterValues,
  context: ThreadStarterContext,
): string {
  const fields = new Map(starter.fields.map((field) => [field.id, field]));
  return template.replace(PLACEHOLDER, (_match, idPrefix: string | undefined, name: string) => {
    if (idPrefix !== undefined) return values[name] ?? "";
    switch (name) {
      case "request":
        return context.request.trim();
      case "project":
        return context.project;
      case "projectPath":
        return context.projectPath;
      case "baseBranch":
        return context.baseBranch ?? "";
    }
    const field = fields.get(name);
    const value = values[name] ?? "";
    if (field?.type === "thread") {
      if (value === "") return "";
      return context.candidates.find((candidate) => candidate.threadId === value)?.title ?? value;
    }
    // A choice renders its value, which skills read as a key (`beads`, `ask`); the label is for people.
    return value.trim();
  });
}

const firstLine = (text: string) => text.trim().split("\n", 1)[0]?.trim().slice(0, 80) ?? "";

export type ThreadStarterPlan =
  /** Send the message to an existing thread instead of starting one. */
  | { readonly kind: "route"; readonly threadId: string; readonly message: string }
  /** Start a thread with a fixed title, the starter's workspace, label and group. */
  | {
      readonly kind: "launch";
      readonly title: string;
      readonly message: string;
      readonly envMode: "local" | "worktree";
      readonly label: ThreadLabel | null;
      /** Start a new group named after the thread, with the thread as its heading. */
      readonly leadsNewGroup: boolean;
    };

/** What sending a starter draft does. */
export function planThreadStarter(
  starter: ThreadStarter,
  values: ThreadStarterValues,
  context: ThreadStarterContext,
): ThreadStarterPlan {
  values = validThreadStarterValues(starter, values, context.candidates, context.projectId);
  const routeTo = starter.routeVia === undefined ? "" : (values[starter.routeVia] ?? "");
  if (routeTo !== "") {
    const template = starter.routeMessage ?? starter.message;
    return {
      kind: "route",
      threadId: routeTo,
      message: renderThreadStarterTemplate(template, starter, values, context),
    };
  }
  const message = renderThreadStarterTemplate(starter.message, starter, values, context);
  const rendered =
    starter.title === undefined
      ? ""
      : firstLine(renderThreadStarterTemplate(starter.title, starter, values, context));
  const title = rendered || firstLine(context.request) || starter.label;
  return {
    kind: "launch",
    title,
    message,
    envMode: starter.workspace === "worktree" ? "worktree" : "local",
    label: starter.badge === undefined ? null : { badge: starter.badge },
    leadsNewGroup: starter.group === "lead",
  };
}
