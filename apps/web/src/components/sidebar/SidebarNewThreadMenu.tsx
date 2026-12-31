import type { ThreadStarterOption } from "@t3tools/client-runtime/thread-starters";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT } from "gt-react";
import { ChevronDownIcon, RadioTowerIcon, SquarePenIcon, UserRoundPlusIcon } from "lucide-react";
import { useState } from "react";

import { ThreadLabelBadge } from "../ThreadLabelBadge";
import { ThreadStarterSkillScans, useThreadStarterOptions } from "../ThreadStarterSkills";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { SidebarMenuButton } from "../ui/sidebar";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

/**
 * The chevron half of the sidebar's New thread button: a plain thread, each role the target
 * project's skills can start, and the dispatcher thread when one exists.
 */
export function SidebarNewThreadMenu(props: {
  disabled: boolean;
  /** Read when the menu opens: the project New thread would start in. */
  resolveProjectRef: () => ScopedProjectRef | null;
  /** Read when the menu opens. */
  resolveDispatcher: () => ScopedThreadRef | null;
  onNewThread: () => void;
  onStartStarter: (projectRef: ScopedProjectRef, option: ThreadStarterOption) => void;
  onOpenThread: (threadRef: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [projectRef, setProjectRef] = useState<ScopedProjectRef | null>(null);
  const [dispatcher, setDispatcher] = useState<ScopedThreadRef | null>(null);
  const starters = useThreadStarterOptions(open ? projectRef : null);
  return (
    <Menu
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setProjectRef(props.resolveProjectRef());
          setDispatcher(props.resolveDispatcher());
        }
        setOpen(next);
      }}
    >
      <SharedTooltipTrigger
        render={
          <MenuTrigger
            disabled={props.disabled}
            render={
              <SidebarMenuButton
                size="icon"
                type="button"
                aria-label={gt`More ways to start`}
                className="h-7 w-4 shrink-0"
              />
            }
          />
        }
        label={gt`More ways to start`}
      >
        <ChevronDownIcon className="size-3" />
      </SharedTooltipTrigger>
      <MenuPopup align="end" className="min-w-56">
        {open ? <ThreadStarterSkillScans projectRef={projectRef} /> : null}
        <MenuItem onClick={props.onNewThread}>
          <SquarePenIcon />
          <T>Thread</T>
        </MenuItem>
        {starters.length > 0 && projectRef !== null ? (
          <>
            <MenuSeparator />
            {starters.map((option) => (
              <MenuItem
                key={option.skillName}
                onClick={() => props.onStartStarter(projectRef, option)}
              >
                <UserRoundPlusIcon />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{option.starter.label}</span>
                  {option.starter.description ? (
                    <span className="truncate text-muted-foreground text-xs">
                      {option.starter.description}
                    </span>
                  ) : null}
                </span>
                {option.starter.badge ? <ThreadLabelBadge badge={option.starter.badge} /> : null}
              </MenuItem>
            ))}
          </>
        ) : null}
        {dispatcher ? (
          <>
            <MenuSeparator />
            <MenuItem onClick={() => props.onOpenThread(dispatcher)}>
              <RadioTowerIcon />
              <T>Open dispatcher</T>
            </MenuItem>
          </>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
