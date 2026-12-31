import { useAtomMount, useAtomValue } from "@effect/atom-react";
import { resolveProviderSkillsForCwd } from "@t3tools/client-runtime/providerSkills";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  threadStarterCandidates,
  threadStarterChoices,
  threadStarterDefaults,
  threadStarterOptions,
  threadsWithBadge,
  type ThreadStarterOption,
} from "@t3tools/client-runtime/thread-starters";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerConfig } from "@t3tools/contracts/server";
import type { ThreadStarterField } from "@t3tools/contracts/threadStarter";
import { msg } from "gt-i18n";
import { Text, TextInput, type TextInputEdit, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import type { NewChatStarter } from "../../state/newChat.ts";
import { providerWorkspaceSnapshotRefresh } from "../../state/providerWorkspace.ts";
import { environmentThreadShells } from "../../state/threads.ts";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay, type MenuItem } from "../../ui/MenuButton.tsx";
import { useTheme } from "../../ui/theme.ts";
import { ThreadLabelBadge } from "../home/ThreadLabelBadge.tsx";

/** The roles a new chat can start as in a project: each listed skill's starter, once per name. */
export function newChatStarterOptions(
  config: ServerConfig | null,
  projectCwd: string,
): ReadonlyArray<ThreadStarterOption> {
  return threadStarterOptions(
    (config?.providers ?? []).map((provider) => resolveProviderSkillsForCwd(provider, projectCwd)),
  );
}

/**
 * Asks every usable provider to scan the project's folder for skills, as the composer does for
 * its own provider, so roles from a folder no other surface has scanned still list.
 */
export function NewChatStarterSkillScans(props: {
  readonly config: ServerConfig | null;
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
}) {
  if (props.cwd === "") return null;
  return (props.config?.providers ?? [])
    .filter((provider) => provider.enabled && provider.installed)
    .map((provider) => (
      <ProviderSkillScan
        key={provider.instanceId}
        environmentId={props.environmentId}
        instanceId={provider.instanceId}
        cwd={props.cwd}
      />
    ));
}

function ProviderSkillScan(props: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly cwd: string;
}) {
  useAtomMount(providerWorkspaceSnapshotRefresh(props));
  return null;
}

/** Live threads of one machine, as starter `thread` fields and the dispatcher lookup see them. */
export function newChatStarterThreads(
  shells: ReadonlyArray<EnvironmentThreadShell>,
  environmentId: EnvironmentId,
) {
  return shells.filter(
    (shell) => shell.environmentId === environmentId && shell.archivedAt === null,
  );
}

const THREAD_ROLE = "role:thread";
const OPEN_DISPATCHER = "role:dispatcher";
const NO_THREAD = "thread:none";

const CONTROL_LAYOUT = {
  flexDirection: "row" as const,
  alignItems: "center" as const,
  gap: 6,
  height: 44,
  paddingLeft: 8,
  paddingRight: 8,
  flexShrink: 1,
};
const FIELD_ROW_LAYOUT = {
  flexDirection: "row" as const,
  alignItems: "center" as const,
  gap: 8,
  minHeight: 44,
  paddingLeft: 8,
  paddingRight: 8,
};
const FIELD_LABEL_LAYOUT = { width: 112 } as const;
const FIELD_VALUE_LAYOUT = { flex: 1, minWidth: 0 } as const;

// Keeps a field's text while its edits would be dropped.
const rejectEdit = (edit: TextInputEdit) => edit.text;

const menuItem = (id: string, title: string, on: boolean, subtitle?: string): MenuItem => ({
  id,
  title,
  group: "",
  on,
  ...(subtitle === undefined ? {} : { subtitle }),
});

/**
 * apps/mobile's NewTaskStarterBar: the role a new chat starts as, above the composer: Thread, a
 * skill's starter, or Open dispatcher. A starter shows its description and visible fields.
 */
export function NewChatStarterBar(props: {
  readonly starter: NewChatStarter | undefined;
  readonly options: ReadonlyArray<ThreadStarterOption>;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  /** While the draft sends, its role and fields stay as sent. */
  readonly disabled: boolean;
  readonly onChange: (starter: NewChatStarter | undefined) => void;
  readonly onSelectWorkspace: (mode: "local" | "worktree") => void;
  readonly onOpenThread: (thread: EnvironmentThreadShell) => void;
}) {
  const theme = useTheme();
  const m = useMessages();
  const threads = newChatStarterThreads(
    useAtomValue(environmentThreadShells.threadShellsAtom),
    props.environmentId,
  );
  const candidates = threadStarterCandidates(threads);
  const dispatcherId = threadsWithBadge(candidates, "dispatcher")[0]?.threadId;
  const dispatcher = threads.find((thread) => thread.id === dispatcherId);
  const option = props.options.find((entry) => entry.skillName === props.starter?.skillName);
  // A role whose skill is not listed (yet) still shows, so it can be switched back to Thread.
  if (props.options.length === 0 && dispatcher === undefined && props.starter === undefined) {
    return null;
  }
  const values = props.starter?.values ?? {};
  const choose = (id: string) => {
    if (id === OPEN_DISPATCHER) {
      if (dispatcher) props.onOpenThread(dispatcher);
      return;
    }
    if (id === THREAD_ROLE) {
      props.onChange(undefined);
      return;
    }
    const picked = props.options.find((entry) => `role:skill:${entry.skillName}` === id);
    if (!picked) return;
    props.onChange({
      skillName: picked.skillName,
      values: threadStarterDefaults(picked.starter, candidates, props.projectId),
    });
    props.onSelectWorkspace(picked.starter.workspace === "worktree" ? "worktree" : "local");
  };
  const threadRole = m(msg({ context: "new thread role, a plain thread" })`Thread`);
  const roleLabel = option?.starter.label ?? props.starter?.skillName ?? threadRole;
  const items = [
    menuItem(THREAD_ROLE, threadRole, props.starter === undefined),
    ...props.options.map(({ skillName, starter }) =>
      menuItem(
        `role:skill:${skillName}`,
        starter.label,
        option?.skillName === skillName,
        starter.description,
      ),
    ),
    ...(dispatcher ? [menuItem(OPEN_DISPATCHER, m(msg("Open dispatcher")), false)] : []),
  ];
  return (
    <View layout={{ gap: 2, paddingBottom: 4 }}>
      <View layout={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <View layout={CONTROL_LAYOUT}>
          <Icon name="person.crop.circle" size={16} color={theme.iconMuted} />
          <Text fontSize={14} fontWeight="medium" color={theme.muted} numberOfLines={1}>
            {roleLabel}
          </Text>
          {option?.starter.badge ? (
            <ThreadLabelBadge badge={option.starter.badge} color={theme.muted} />
          ) : null}
          <Icon name="chevron.down" size={11} color={theme.iconMuted} />
          {props.disabled ? null : (
            <MenuOverlay
              items={items}
              onSelect={choose}
              accessibilityTitle={m(msg`Role: ${{ role: roleLabel }}`)}
            />
          )}
        </View>
        {option?.starter.description ? (
          <Text fontSize={12} color={theme.muted} numberOfLines={2} layout={{ flexShrink: 1 }}>
            {option.starter.description}
          </Text>
        ) : null}
      </View>
      {option && props.starter
        ? option.starter.fields
            .filter((field) => field.hidden !== true)
            .map((field) => (
              <StarterFieldRow
                key={`${option.skillName}:${field.id}`}
                field={field}
                value={values[field.id] ?? ""}
                choices={threadStarterChoices(field, candidates, props.projectId)}
                disabled={props.disabled}
                onChange={(value) =>
                  props.onChange({
                    skillName: option.skillName,
                    values: { ...values, [field.id]: value },
                  })
                }
              />
            ))
        : null}
    </View>
  );
}

function StarterFieldRow(props: {
  readonly field: ThreadStarterField;
  readonly value: string;
  readonly choices: ReturnType<typeof threadStarterChoices>;
  readonly disabled: boolean;
  readonly onChange: (value: string) => void;
}) {
  const theme = useTheme();
  const m = useMessages();
  const { field } = props;
  const none = field.emptyLabel ?? m(msg({ context: "no thread picked" })`None`);
  const picker = (current: string, items: ReadonlyArray<MenuItem>) => (
    <View layout={{ ...CONTROL_LAYOUT, paddingLeft: 0 }}>
      <Text fontSize={14} color={theme.foreground} numberOfLines={1} layout={{ flexShrink: 1 }}>
        {current}
      </Text>
      <Icon name="chevron.down" size={11} color={theme.iconMuted} />
      {props.disabled ? null : (
        <MenuOverlay
          items={items}
          onSelect={(id) => props.onChange(id === NO_THREAD ? "" : id)}
          accessibilityTitle={`${field.label}: ${current}`}
        />
      )}
    </View>
  );
  return (
    <View layout={FIELD_ROW_LAYOUT}>
      <Text fontSize={14} color={theme.muted} numberOfLines={1} layout={FIELD_LABEL_LAYOUT}>
        {field.required === true ? `${field.label} *` : field.label}
      </Text>
      <View layout={FIELD_VALUE_LAYOUT}>
        {field.type === "text" ? (
          <TextInput
            defaultValue={props.value}
            placeholder={field.placeholder ?? ""}
            {...(props.disabled ? { onBeforeTextChange: rejectEdit } : {})}
            onTextChanged={(change) => props.onChange(change.text)}
            layout={{ height: 40 }}
          />
        ) : field.type === "choice" ? (
          picker(
            field.options?.find((choice) => choice.value === props.value)?.label ?? props.value,
            (field.options ?? []).map((choice) =>
              menuItem(choice.value, choice.label, choice.value === props.value),
            ),
          )
        ) : (
          picker(props.choices.find((choice) => choice.threadId === props.value)?.title ?? none, [
            menuItem(NO_THREAD, none, props.value === ""),
            ...props.choices.map((choice) =>
              menuItem(choice.threadId, choice.title, choice.threadId === props.value),
            ),
          ])
        )}
      </View>
    </View>
  );
}
