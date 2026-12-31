import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  threadGroupLead,
  threadGroupPinnable,
  threadGroupPullRequestCount,
  threadGroups,
  type ThreadGroupDestination,
} from "@t3tools/client-runtime/state/thread-groups";
import {
  canSnooze,
  hasQueuedTurnStart,
  QUEUED_TURN_START_GRACE_MS,
} from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import * as Schema from "effect/Schema";
import {
  useLayoutEffect,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useDeadlinePassed } from "../../hooks/useDeadline";
import { observeResize } from "~/lib/observeResize";
import { useUiStateStore } from "../../uiStateStore";
import { pickSnoozePreset, resolveSnoozePresets, type SnoozePreset } from "../Sidebar.snooze";
import { requestCustomSnooze } from "../customSnoozeDialogStore";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import type { ProjectIconColor } from "@t3tools/contracts/project";
import { T, useGT, useMessages } from "gt-react";
import {
  AlarmClockOffIcon,
  ClockIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  EllipsisIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  SquarePenIcon,
  Undo2Icon,
  UngroupIcon,
} from "lucide-react";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { ThreadGroupIcon } from "../ProjectFavicon";
import { projectIconTintClassName } from "../../projectIconColors";
import {
  animateSidebarLayoutChanges,
  resolveThreadLastVisitedAt,
  type SidebarSection,
} from "../Sidebar.logic";
import {
  SIDEBAR_GROUP_DRAG_OFFSET,
  SIDEBAR_SORTABLE_DRAG_DISABLED,
  SIDEBAR_SORTABLE_DRAG_ENABLED,
  SnoozeWakeLabel,
  TopStatusIcon,
  resolveSidebarThreadStatus,
  resolveThreadStatusPresentation,
  ThreadRenameInput,
} from "./SidebarThreadRow";
import { ThreadLabelBadge } from "../ThreadLabelBadge";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
  MenuSub,
  MenuSubTrigger,
  MenuSubPopup,
  MenuItemDetail,
} from "../ui/menu";

type Thread = EnvironmentThreadShell;
interface Outline {
  readonly id: string;
  readonly group: ThreadGroup;
  readonly members: readonly Thread[];
  /** The member shown as the heading. It gets no row of its own. */
  readonly lead: Thread | undefined;
  /** The members listed under the heading: every member but the lead. */
  readonly rows: readonly Thread[];
  /** The Settled page lists only some of the group's loaded settled threads. */
  readonly partial: boolean;
  readonly section: SidebarSection;
  readonly active: boolean;
  readonly collapsed: boolean;
  /**
   * The user folded the group while one of its threads was open, so that thread's row hides too.
   * A thread opened later inside a folded group still shows under the heading, as a reveal.
   */
  readonly hidesOpenThread: boolean;
  readonly sharedWakeAt: string | null;
}

// Lower is more urgent. A status left out, like offline, leaves the heading its count.
const HEADING_STATUS_RANK: Partial<Record<ThreadListStatus, number>> = {
  input: 0,
  approval: 1,
  request: 2,
  limited: 2,
  failed: 3,
  preparing: 4,
  working: 4,
  waiting: 5,
};
const UNREAD_DONE_RANK = 6;

/** The status of the member whose row status is most urgent, or null when none has one. */
function resolveHeadingStatus(
  members: readonly Thread[],
  localLastVisitedAtById: Readonly<Record<string, string>>,
) {
  let best: { status: ThreadListStatus; unread: boolean; goal: boolean; rank: number } | null =
    null;
  for (const thread of members) {
    const lastVisitedAt = resolveThreadLastVisitedAt(
      thread.lastVisitedAt,
      localLastVisitedAtById[scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))],
    );
    const row = { ...thread, lastVisitedAt };
    const status = resolveThreadListRowStatus(row);
    const unread = status === "ready" && hasUnseenCompletion(row);
    const rank =
      status === "ready" ? (unread ? UNREAD_DONE_RANK : undefined) : HEADING_STATUS_RANK[status];
    if (rank !== undefined && (best === null || rank < best.rank)) {
      best = { status, unread, goal: thread.goal?.status === "active", rank };
    }
  }
  return best;
}

/** The group of a heading's row id. Undefined for a thread row. */
export const outlineGroupId = (rowId: string) => /^group:[a-z]+:(.+)$/.exec(rowId)?.[1];
/** The section a heading's row id lists in. */
export const outlineSection = (rowId: string) => /^group:([a-z]+):/.exec(rowId)?.[1];

// Snoozed and Settled hold threads set aside, so their groups start collapsed.
const startsCollapsed = (section: SidebarSection) => section === "snoozed" || section === "settled";

// A saved key is a group toggled away from how its section starts. Pinned and Active cannot
// list the same group together, so sharing the bare group id preserves the state across
// pin/unpin and keeps existing saved entries working. Parked shelves keep section-scoped keys
// so toggling there never collapses or expands the same group above the viewport.
function collapseKey(section: SidebarSection, groupId: string) {
  return startsCollapsed(section) ? `${section}:${groupId}` : groupId;
}

// One outline for each group in each section. `toggled` holds collapse keys.
function sidebarOutlines(
  sections: ReadonlyArray<readonly [SidebarSection, readonly Thread[]]>,
  toggled: ReadonlySet<string>,
  activeKey: string | null,
  /** Collapse key to the open thread the user folded the group over. */
  foldedOver: ReadonlyMap<string, string>,
  settledThreads: readonly Thread[],
  loadedThreads: readonly Thread[],
) {
  const result = new Map<string, Outline>();
  const settledGroups = threadGroups(settledThreads);
  // A group's icon lives on its members; the first that has one shows in every section.
  const groupIcons = new Map<string, NonNullable<ThreadGroup["icon"]>>();
  for (const thread of loadedThreads) {
    if (thread.group?.icon && !groupIcons.has(thread.group.id))
      groupIcons.set(thread.group.id, thread.group.icon);
  }
  for (const [section, threads] of sections) {
    for (const [groupId, members] of threadGroups(threads)) {
      const keys = members.map((t) => scopedThreadKey(scopeThreadRef(t.environmentId, t.id)));
      const id = `group:${section}:${groupId}`;
      const group = members[0]!.group!;
      const icon = groupIcons.get(groupId);
      const lead = threadGroupLead(members);
      const outline = {
        id,
        group: icon ? { ...group, icon } : group,
        section,
        members,
        lead,
        rows: lead ? members.filter((member) => member !== lead) : members,
        partial:
          section === "settled" && (settledGroups.get(groupId)?.length ?? 0) > members.length,
        active: activeKey !== null && keys.includes(activeKey),
        collapsed: toggled.has(collapseKey(section, groupId)) !== startsCollapsed(section),
        hidesOpenThread:
          activeKey !== null &&
          keys.includes(activeKey) &&
          foldedOver.get(collapseKey(section, groupId)) === activeKey,
        sharedWakeAt:
          section === "snoozed" && members.every((t) => t.snoozedUntil === members[0]!.snoozedUntil)
            ? (members[0]!.snoozedUntil ?? null)
            : null,
      };
      for (const key of keys) result.set(key, outline);
    }
  }
  return result;
}

const COLLAPSED_GROUPS_KEY = "t3code:sidebar:collapsed-groups";
const CollapsedGroupIds = Schema.Array(Schema.String);
const MAX_COLLAPSED_GROUPS = 200;
const NO_COLLAPSED_GROUPS: ReadonlyArray<string> = [];
const NO_FOLDS: ReadonlyMap<string, string> = new Map();

/**
 * The sidebar's group outlines and the collapse state they depend on. This is a hook so that
 * its maps are frozen for the sidebar: a map built in the sidebar's render and read on both
 * sides of a hook call stops the compiler from caching the drag callbacks.
 */
export function useSidebarOutlines(input: {
  readonly sections: ReadonlyArray<readonly [SidebarSection, readonly Thread[]]>;
  readonly routeKey: string | null;
  /** Every thread key the sections list, in order. */
  readonly threadKeys: readonly string[];
  /** Every loaded settled thread, to tell a group the Settled page shows in part. */
  readonly settledThreads: readonly Thread[];
  /** Every loaded thread, so a heading finds its group's icon in a closed section. */
  readonly loadedThreads: readonly Thread[];
}) {
  const { routeKey, threadKeys } = input;
  const [stored, setStored] = useLocalStorage(
    COLLAPSED_GROUPS_KEY,
    NO_COLLAPSED_GROUPS,
    CollapsedGroupIds,
  );
  const [foldedOver, setFoldedOver] = useState<ReadonlyMap<string, string>>(NO_FOLDS);
  // A fold hides only the thread that was open when it was made; opening another expires it,
  // so a later return to that thread reveals it like any other.
  const [foldedOverRouteKey, setFoldedOverRouteKey] = useState(routeKey);
  if (foldedOverRouteKey !== routeKey) {
    setFoldedOverRouteKey(routeKey);
    if (foldedOver.size > 0) setFoldedOver(NO_FOLDS);
  }
  const toggleGroup = (section: SidebarSection, groupId: string) => {
    const key = collapseKey(section, groupId);
    const folding = stored.includes(key) === startsCollapsed(section);
    const openInGroup =
      routeKey !== null && outlines.get(routeKey)?.id === `group:${section}:${groupId}`;
    // Folding over the open thread hides it too; unfolding forgets that.
    setFoldedOver((current) => {
      const next = new Map(current);
      if (folding && openInGroup) next.set(key, routeKey);
      else next.delete(key);
      return next;
    });
    // The list can hide a group's threads, so ids it does not show stay saved. The cap bounds storage.
    setStored((ids) =>
      ids.includes(key)
        ? ids.filter((id) => id !== key)
        : [...ids, key].slice(-MAX_COLLAPSED_GROUPS),
    );
  };
  const outlines = sidebarOutlines(
    input.sections,
    new Set(stored),
    routeKey,
    foldedOver,
    input.settledThreads,
    input.loadedThreads,
  );
  return {
    /** By thread key. */
    outlines,
    /** By heading row id. */
    groupOutlines: new Map([...outlines.values()].map((outline) => [outline.id, outline])),
    /** By group id. A group with rows in two sections has two outlines; either names it. */
    groupOutlinesByGroup: new Map(
      [...outlines.values()].map((outline) => [outline.group.id, outline]),
    ),
    toggleGroup,
    // A collapsed group still shows a thread opened inside it, so settling it finds the thread after it.
    orderedThreadKeys: threadKeys.filter((key) => {
      const outline = outlines.get(key);
      return !outline?.collapsed || (key === routeKey && !outline.hidesOpenThread);
    }),
  };
}

export function SidebarThreadGroup(props: {
  outline: Outline;
  canEdit: boolean;
  canSettle: boolean;
  canPin: boolean;
  /** Pins the threads under the heading, or in Pinned unpins every pinned thread of the group. */
  onPin: (outlineId: string) => void;
  /** Dragging the heading moves the group. */
  draggable: boolean;
  /** The drag left the list, so the heading stays in place. */
  contextDrag: boolean;
  onToggle: () => void;
  onSettle: () => void;
  timestampFormat: TimestampFormat;
  onSnooze: (choice: Pick<SnoozePreset, "snoozedUntil">) => void;
  onWake: () => void;
  onEdit: (action: "rename" | "dissolve") => void;
  /** Read when the menu opens: the projects and machines a new thread in the group can start in. */
  newThreadDestinations: () => readonly ThreadGroupDestination[];
  onNewThread: (projectRef: ScopedProjectRef) => void;
  tint: ProjectIconColor | undefined;
  /** The open thread is the group's lead. */
  leadSelected: boolean;
  /** Opens the lead, as a click on its row would. */
  onOpenLead: (event: ReactMouseEvent, threadRef: ScopedThreadRef) => void;
  /** The title being typed while the lead is renamed in place of its row, or null. */
  leadRenamingTitle: string | null;
  onStartRename: (threadRef: ScopedThreadRef, title: string) => void;
  onRenameTitleChange: (title: string) => void;
  onCommitRename: (threadRef: ScopedThreadRef, title: string) => void;
  onCancelRename: () => void;
}) {
  const gt = useGT();
  const { group, active, collapsed, members, id, section, lead, rows } = props.outline;
  const leadRef = lead ? scopeThreadRef(lead.environmentId, lead.id) : null;
  const leadRename =
    leadRef !== null && props.leadRenamingTitle !== null
      ? { threadRef: leadRef, title: props.leadRenamingTitle }
      : null;
  const settled = section === "settled";
  const snoozed = section === "snoozed";
  const m = useMessages();
  const [presets, setPresets] = useState<readonly SnoozePreset[]>([]);
  const [destinations, setDestinations] = useState<readonly ThreadGroupDestination[]>([]);
  const { environmentId } = members[0]!;
  const [menuOpen, setMenuOpen] = useState(false);
  // Right click opens the menu at the pointer; the ⋯ button opens it under the button.
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  // Read when the menu opens and advanced only at the edges of a member's
  // queued-turn grace, the one clock input to whether the group may snooze. The
  // grace spans both sides of the message time, so a message dated ahead by
  // another device's clock enters it later.
  const [snoozeGateNowMs, setSnoozeGateNowMs] = useState(0);
  const snoozeGateNow = new Date(snoozeGateNowMs).toISOString();
  let snoozeGateEdgeAt: number | null = null;
  if (menuOpen && !snoozed) {
    for (const member of members) {
      const messageAt = Date.parse(member.latestUserMessageAt ?? "");
      if (Number.isNaN(messageAt)) continue;
      if (!hasQueuedTurnStart(member, { now: member.latestUserMessageAt ?? "" })) continue;
      // The grace holds through its last millisecond, so it ends one after.
      for (const edgeAt of [
        messageAt - QUEUED_TURN_START_GRACE_MS,
        messageAt + QUEUED_TURN_START_GRACE_MS + 1,
      ]) {
        if (edgeAt <= snoozeGateNowMs) continue;
        if (snoozeGateEdgeAt === null || edgeAt < snoozeGateEdgeAt) snoozeGateEdgeAt = edgeAt;
      }
    }
  }
  const snoozeGateEdgePassed = useDeadlinePassed(snoozeGateEdgeAt);
  if (snoozeGateEdgePassed && snoozeGateEdgeAt !== null) {
    const edgeAt = snoozeGateEdgeAt;
    // Reading the clock in the updater moves past every edge that passed meanwhile
    // (e.g. across a laptop sleep) in one step.
    setSnoozeGateNowMs(() => Math.max(Date.now(), edgeAt));
  }
  const prepareMenu = () => {
    const now = new Date();
    setSnoozeGateNowMs(now.getTime());
    setDestinations(props.newThreadDestinations());
    if (!snoozed) setPresets(resolveSnoozePresets(now, props.timestampFormat, environmentId, m));
  };
  const sharedWake = props.outline.sharedWakeAt;
  const localLastVisitedAtById = useUiStateStore((state) =>
    collapsed ? state.threadLastVisitedAtById : null,
  );
  const leadKey = lead ? scopedThreadKey(scopeThreadRef(lead.environmentId, lead.id)) : null;
  // Expanded, a lead heading shows the lead's own status; its members show theirs on their rows.
  const leadLocalLastVisitedAt = useUiStateStore((state) =>
    leadKey === null || collapsed ? undefined : state.threadLastVisitedAtById[leadKey],
  );
  const headingStatus = localLastVisitedAtById
    ? resolveHeadingStatus(members, localLastVisitedAtById)
    : null;
  const status = headingStatus
    ? resolveThreadStatusPresentation(gt, { ...headingStatus, woke: false })
    : lead && !collapsed
      ? resolveSidebarThreadStatus(
          lead,
          resolveThreadLastVisitedAt(lead.lastVisitedAt, leadLocalLastVisitedAt),
          null,
          gt,
        ).topStatus
      : null;
  const headingName = lead?.title ?? group.name;
  const headingCount = lead ? rows.length : members.length;
  const pullRequestCount = threadGroupPullRequestCount(members);
  const pullRequestLabel = `${pullRequestCount}${props.outline.partial ? "+" : ""}`;
  const { listeners, node, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled:
      props.draggable && leadRename === null
        ? SIDEBAR_SORTABLE_DRAG_ENABLED
        : SIDEBAR_SORTABLE_DRAG_DISABLED,
    animateLayoutChanges: animateSidebarLayoutChanges,
  });
  const [cutOffName, setCutOffName] = useState<string | null>(null);
  const headingNameNode = (
    <SharedTooltipTrigger
      render={
        <span
          ref={(name) => {
            if (name === null) return;
            return observeResize(name, () =>
              setCutOffName(name.scrollWidth > name.clientWidth ? headingName : null),
            );
          }}
          className="min-w-0 flex-1 truncate"
          dir={textDirection(headingName)}
        />
      }
      label={headingName}
      align="start"
      disabled={cutOffName !== headingName || isDragging || menuOpen}
    >
      {headingName}
    </SharedTooltipTrigger>
  );
  const navigationParent =
    section === "active" || section === "pinned" ? undefined : `shelf:${section}`;
  const dragging = isDragging && !props.contextDrag;
  const offset = dragging ? (transform?.y ?? 0) : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the lifted heading's offset to its member rows, so they move in the same frame
  useLayoutEffect(() => {
    const keys = new Set(
      members.map((t) => scopedThreadKey(scopeThreadRef(t.environmentId, t.id))),
    );
    for (
      let row = node.current?.nextElementSibling;
      row instanceof HTMLElement && keys.has(row.dataset.threadItem ?? "");
      row = row.nextElementSibling
    ) {
      if (offset === null) row.style.removeProperty(SIDEBAR_GROUP_DRAG_OFFSET);
      else row.style.setProperty(SIDEBAR_GROUP_DRAG_OFFSET, `${offset}px`);
    }
  }, [members, node, offset]);
  return (
    <li
      ref={setNodeRef}
      // The gap above is padding: the drag preview sums row heights and ignores margins.
      className={cn(
        "group/thread-group relative flex shrink-0 list-none items-center pt-1",
        lead?.label?.text ? "h-11" : "h-9",
        props.tint &&
          cn(
            "isolate before:absolute before:inset-x-0 before:top-1 before:bottom-0 before:-z-10 before:rounded-t-md",
            (collapsed || rows.length === 0) && "before:rounded-b-md",
            projectIconTintClassName(props.tint),
          ),
        dragging && "z-20 rounded-md bg-sidebar shadow-lg",
      )}
      style={{
        transform: props.contextDrag ? undefined : CSS.Translate.toString(transform),
        transition,
        visibility: !dragging && transform?.scaleY === 0 ? "hidden" : undefined,
      }}
      // React bubbles events from the portaled menu here; only the heading's own DOM counts.
      onPointerDown={(event) => {
        if (event.currentTarget.contains(event.target as Node)) listeners?.onPointerDown?.(event);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        if (!event.currentTarget.contains(event.target as Node)) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        // The keyboard menu key reports no pointer position.
        setMenuPoint(
          event.clientX === 0 && event.clientY === 0
            ? { x: bounds.left, y: bounds.bottom }
            : { x: event.clientX, y: event.clientY },
        );
        prepareMenu();
        setMenuOpen(true);
      }}
    >
      {lead ? (
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={
            collapsed
              ? gt`Show threads in ${{ name: group.name }}`
              : gt`Hide threads in ${{ name: group.name }}`
          }
          onClick={props.onToggle}
          // Arrow keys on the heading fold through here, since the heading itself opens the lead.
          data-sidebar-toggle-for={id}
          className="flex h-full w-5 shrink-0 cursor-pointer items-center justify-center rounded-md outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <ChevronDownIcon
            className={cn("size-3 shrink-0 text-icon-muted", collapsed && "-rotate-90")}
          />
        </button>
      ) : null}
      {leadRename ? (
        // The lead has no row, so its title is edited here; an input cannot sit in a button.
        <div
          data-sidebar-row={id}
          data-sidebar-parent={navigationParent}
          className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md ps-1 pe-9"
        >
          {group.icon ? <ThreadGroupIcon icon={group.icon} className="size-4 shrink-0" /> : null}
          <ThreadRenameInput
            title={leadRename.title}
            onTitleChange={props.onRenameTitleChange}
            onCommit={() => props.onCommitRename(leadRename.threadRef, leadRename.title)}
            onCancel={props.onCancelRename}
          />
        </div>
      ) : (
        <button
          type="button"
          data-sidebar-row={id}
          data-sidebar-parent={navigationParent}
          // A lead heading opens its thread; its chevron folds the group.
          {...(lead && leadRef
            ? {
                "aria-current": props.leadSelected ? ("page" as const) : undefined,
                onClick: (event: ReactMouseEvent) => props.onOpenLead(event, leadRef),
                onKeyDown: (event: ReactKeyboardEvent) => {
                  if (event.key !== "F2" || event.target !== event.currentTarget) return;
                  event.preventDefault();
                  props.onStartRename(leadRef, lead.title);
                },
                onDoubleClick: (event: ReactMouseEvent) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  props.onStartRename(leadRef, lead.title);
                },
              }
            : { "aria-expanded": !collapsed, onClick: props.onToggle })}
          className={cn(
            // The count ends where the rows' status icons end. A touch screen shows the menu button beside it.
            "flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md pe-2.5 any-pointer-coarse:pe-9 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            lead ? "ps-1" : "ps-1.5",
            props.leadSelected
              ? "bg-sidebar-row-active text-sidebar-foreground"
              : props.outline.hidesOpenThread
                ? // The open thread is folded inside: the heading marks where you are.
                  "bg-sidebar-row-active/50 text-sidebar-foreground hover:bg-sidebar-row-hover"
                : active
                  ? "text-sidebar-foreground hover:bg-sidebar-row-hover"
                  : "text-sidebar-foreground/75 hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
          )}
        >
          {lead ? null : (
            <ChevronDownIcon
              className={cn("size-3 shrink-0 text-icon-muted", collapsed && "-rotate-90")}
            />
          )}
          {group.icon ? <ThreadGroupIcon icon={group.icon} className="size-4 shrink-0" /> : null}
          {lead ? (
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex min-w-0 items-center gap-1.5">
                {lead.label?.badge ? <ThreadLabelBadge badge={lead.label.badge} /> : null}
                {headingNameNode}
              </span>
              {lead.label?.text ? (
                <span className="truncate text-xs font-normal text-secondary-label" dir="auto">
                  {lead.label.text}
                </span>
              ) : null}
            </span>
          ) : (
            headingNameNode
          )}
          {sharedWake ? (
            <span className="flex shrink-0 items-center gap-1 text-xs font-normal text-info-foreground">
              <ClockIcon className="size-3" />
              <SnoozeWakeLabel snoozedUntil={sharedWake} />
            </span>
          ) : null}
          {pullRequestCount > 0 ? (
            <span className="flex shrink-0 items-center gap-0.5 text-xs font-normal text-secondary-label tabular-nums">
              <PullRequestGlyph.pullRequest aria-hidden className="size-3" />
              <span aria-hidden>{pullRequestLabel}</span>
              <span className="sr-only">{gt`Pull requests: ${{ count: pullRequestLabel }}`}</span>
            </span>
          ) : null}
          <span
            className={cn(
              "flex min-w-3 justify-center text-xs font-normal text-secondary-label tabular-nums not-any-pointer-coarse:group-has-[[data-sidebar-action-for]:focus-visible]/thread-group:opacity-0 not-any-pointer-coarse:group-any-hover/thread-group:opacity-0",
              menuOpen && "not-any-pointer-coarse:opacity-0",
            )}
          >
            {status ? (
              <>
                <TopStatusIcon
                  icon={status.icon}
                  className={status.icon === "waiting" ? "text-info-foreground" : status.className}
                />
                <span className="sr-only">{status.label}</span>
              </>
            ) : headingCount > 0 ? (
              <>
                {headingCount}
                {props.outline.partial ? "+" : null}
              </>
            ) : null}
          </span>
        </button>
      )}
      <Menu
        open={menuOpen}
        onOpenChange={(open) => {
          if (open) {
            setMenuPoint(null);
            prepareMenu();
          }
          setMenuOpen(open);
        }}
      >
        {/* Sits over the count, which hides while this shows. The open menu takes the hover. */}
        <span
          className={cn(
            "absolute top-1 right-0.5 bottom-0 flex items-center opacity-0 group-any-hover/thread-group:opacity-100 has-[:focus-visible]:opacity-100 any-pointer-coarse:opacity-100 sm:right-1",
            menuOpen && "opacity-100",
          )}
        >
          <MenuTrigger
            render={
              <Button
                data-sidebar-action-for={id}
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Group actions for ${{ name: group.name }}`}
              />
            }
          >
            <EllipsisIcon />
          </MenuTrigger>
        </span>
        <MenuPopup
          align={menuPoint ? "start" : "end"}
          {...(menuPoint
            ? {
                sideOffset: 0,
                anchor: {
                  getBoundingClientRect: () =>
                    DOMRect.fromRect({ x: menuPoint.x, y: menuPoint.y, width: 0, height: 0 }),
                },
              }
            : {})}
        >
          {destinations.length > 1 ? (
            <MenuSub>
              <MenuSubTrigger>
                <SquarePenIcon />
                <T>New thread in group</T>
              </MenuSubTrigger>
              <MenuSubPopup>
                {destinations.map(({ projectRef, projectLabel, environmentLabel }) => (
                  <MenuItem
                    key={`${projectRef.environmentId}:${projectRef.projectId}`}
                    onClick={() => props.onNewThread(projectRef)}
                  >
                    {projectLabel}
                    {environmentLabel ? <MenuItemDetail>{environmentLabel}</MenuItemDetail> : null}
                  </MenuItem>
                ))}
              </MenuSubPopup>
            </MenuSub>
          ) : (
            <MenuItem
              disabled={destinations.length === 0}
              onClick={() => {
                const [destination] = destinations;
                if (destination) props.onNewThread(destination.projectRef);
              }}
            >
              <SquarePenIcon />
              <T>New thread in group</T>
            </MenuItem>
          )}
          <MenuSeparator />
          {threadGroupPinnable(section) ? (
            <MenuItem disabled={!props.canPin} onClick={() => props.onPin(id)}>
              {section === "pinned" ? <PinOffIcon /> : <PinIcon />}
              {section === "pinned" ? <T>Unpin group</T> : <T>Pin group</T>}
            </MenuItem>
          ) : null}
          <MenuItem disabled={!props.canSettle} onClick={props.onSettle}>
            {settled ? <Undo2Icon /> : <CircleCheckIcon />}
            {settled ? <T>Reopen group</T> : <T>Settle group</T>}
          </MenuItem>
          {snoozed ? (
            <MenuItem disabled={!props.canSettle} onClick={props.onWake}>
              <AlarmClockOffIcon />
              <T>Wake group</T>
            </MenuItem>
          ) : (
            <MenuSub>
              <MenuSubTrigger
                disabled={
                  !props.canSettle || !members.every((t) => canSnooze(t, { now: snoozeGateNow }))
                }
              >
                <ClockIcon />
                <T>Snooze group</T>
              </MenuSubTrigger>
              <MenuSubPopup>
                {presets.map((preset) => (
                  <MenuItem
                    key={preset.id}
                    onClick={() => {
                      const choice = pickSnoozePreset(
                        presets,
                        preset.id,
                        props.timestampFormat,
                        environmentId,
                        m,
                      );
                      if (choice) props.onSnooze(choice);
                    }}
                  >
                    {preset.label}
                    <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
                  </MenuItem>
                ))}
                {presets.length ? <MenuSeparator /> : null}
                <MenuItem
                  onClick={async () => {
                    const choice = await requestCustomSnooze();
                    if (choice) props.onSnooze(choice);
                  }}
                >
                  <T>Custom…</T>
                </MenuItem>
              </MenuSubPopup>
            </MenuSub>
          )}
          <MenuSeparator />
          <MenuItem disabled={!props.canEdit} onClick={() => props.onEdit("rename")}>
            <PencilIcon />
            <T>Edit group</T>
          </MenuItem>
          <MenuItem disabled={!props.canEdit} onClick={() => props.onEdit("dissolve")}>
            <UngroupIcon />
            <T>Ungroup threads</T>
          </MenuItem>
        </MenuPopup>
      </Menu>
    </li>
  );
}
