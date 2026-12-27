import {
  threadStarterCandidates,
  threadStarterChoices,
} from "@t3tools/client-runtime/thread-starters";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import type { ThreadStarterField } from "@t3tools/contracts/threadStarter";
import { useGT } from "gt-react";
import { useId } from "react";

import { type DraftId, type DraftThreadStarter, useComposerDraftStore } from "~/composerDraftStore";
import { useQuietThreadShells } from "~/state/entities";
import { textDirection } from "~/textDirection";
import { ThreadLabelBadge } from "../ThreadLabelBadge";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Toggle, ToggleGroup } from "../ui/toggle-group";

/** The role a starter draft launches: its badge and "New <label>". */
export function DraftStarterHeader(props: { starter: DraftThreadStarter }) {
  const gt = useGT();
  const { label, badge } = props.starter.starter;
  return (
    <p className="mb-2 flex max-w-full items-center justify-center gap-2 text-muted-foreground text-sm">
      {badge ? <ThreadLabelBadge badge={badge} /> : null}
      <span className="min-w-0 truncate">{gt`New ${{ role: label }}`}</span>
    </p>
  );
}

/** The starter's visible fields, written to the draft as the user fills them in. */
export function DraftStarterFields(props: {
  draftId: DraftId;
  starter: DraftThreadStarter;
  projectRef: ScopedProjectRef | null;
}) {
  const fields = props.starter.starter.fields.filter((field) => field.hidden !== true);
  if (fields.length === 0) return null;
  const setValue = (id: string, value: string) =>
    useComposerDraftStore
      .getState()
      .setDraftStarterValues(props.draftId, { ...props.starter.values, [id]: value });
  return (
    <div className="pointer-events-auto mt-3 grid w-full max-w-xl gap-2.5 text-start sm:grid-cols-2">
      {fields.map((field) => (
        <StarterField
          key={field.id}
          field={field}
          value={props.starter.values[field.id] ?? ""}
          projectRef={props.projectRef}
          onChange={(value) => setValue(field.id, value)}
        />
      ))}
    </div>
  );
}

function StarterField(props: {
  field: ThreadStarterField;
  value: string;
  projectRef: ScopedProjectRef | null;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const { field } = props;
  return (
    <div
      className={
        field.type === "text" ? "flex flex-col gap-1 sm:col-span-2" : "flex flex-col gap-1"
      }
    >
      <Label htmlFor={id}>{field.label}</Label>
      {field.type === "text" ? (
        <Input
          id={id}
          size="sm"
          value={props.value}
          placeholder={field.placeholder}
          aria-required={field.required === true}
          onChange={(event) => props.onChange(event.currentTarget.value)}
        />
      ) : field.type === "choice" ? (
        <ToggleGroup
          id={id}
          aria-label={field.label}
          variant="segmented"
          value={[props.value]}
          onValueChange={(next) => {
            const [value] = next;
            if (typeof value === "string") props.onChange(value);
          }}
        >
          {(field.options ?? []).map((option) => (
            <Toggle key={option.value} value={option.value}>
              {option.label}
            </Toggle>
          ))}
        </ToggleGroup>
      ) : (
        <StarterThreadSelect
          id={id}
          field={field}
          value={props.value}
          projectRef={props.projectRef}
          onChange={props.onChange}
        />
      )}
    </div>
  );
}

const NO_THREAD = "";

function StarterThreadSelect(props: {
  id: string;
  field: ThreadStarterField;
  value: string;
  projectRef: ScopedProjectRef | null;
  onChange: (value: string) => void;
}) {
  const gt = useGT();
  const threads = useQuietThreadShells();
  const choices = threadStarterChoices(
    props.field,
    threadStarterCandidates(
      threads.filter((thread) => thread.environmentId === props.projectRef?.environmentId),
    ),
    props.projectRef?.projectId ?? null,
  );
  const emptyLabel = props.field.emptyLabel ?? gt({ context: "no thread picked" })`None`;
  const titleOf = (value: string) =>
    value === NO_THREAD
      ? emptyLabel
      : (choices.find((choice) => choice.threadId === value)?.title ?? emptyLabel);
  return (
    <Select
      value={choices.some((choice) => choice.threadId === props.value) ? props.value : NO_THREAD}
      onValueChange={(value) => props.onChange(typeof value === "string" ? value : NO_THREAD)}
    >
      <SelectTrigger id={props.id} size="sm" aria-label={props.field.label}>
        <SelectValue>{(value: string) => titleOf(value)}</SelectValue>
      </SelectTrigger>
      <SelectPopup>
        <SelectItem value={NO_THREAD}>{emptyLabel}</SelectItem>
        {choices.map((choice) => (
          <SelectItem key={choice.threadId} value={choice.threadId}>
            <span className="truncate" dir={textDirection(choice.title)}>
              {choice.title}
            </span>
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}
