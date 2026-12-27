import { cn } from "~/lib/utils";

/** A thread's role chip, such as `PM`, set by its agent or by the starter that launched it. */
export function ThreadLabelBadge(props: { badge: string; className?: string | undefined }) {
  return (
    <span
      className={cn(
        "inline-flex h-4 max-w-24 shrink-0 items-center truncate rounded-sm bg-muted px-1 font-mono text-3xs font-medium leading-none text-muted-foreground",
        props.className,
      )}
      dir="ltr"
    >
      {props.badge}
    </span>
  );
}
