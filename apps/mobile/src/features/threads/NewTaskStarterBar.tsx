import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { resolveProviderSkillsForCwd } from "@t3tools/client-runtime/providerSkills";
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
import type { MenuAction } from "@react-native-menu/menu";
import { useAtomMount } from "@effect/atom-react";
import { useGT } from "gt-react-native";
import { View } from "react-native";

import { ComposerInlineControl } from "../../components/ComposerToolbar";
import { AppText as Text, AppTextInput as TextInput } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import { useThreadShells } from "../../state/entities";
import { providerWorkspaceSnapshotRefresh } from "../../state/provider-workspace-snapshot-refresh";
import { updateComposerDraftSettings, useComposerDraft } from "../../state/use-composer-drafts";
import { ThreadLabelBadge } from "./ThreadLabelBadge";

/** The roles New thread offers for a project: each listed skill's starter, once per skill name. */
export function newTaskStarterOptions(
  serverConfig: ServerConfig | null | undefined,
  projectCwd: string,
): ReadonlyArray<ThreadStarterOption> {
  return threadStarterOptions(
    (serverConfig?.providers ?? []).map((provider) =>
      resolveProviderSkillsForCwd(provider, projectCwd),
    ),
  );
}

/**
 * Asks every usable provider to scan the project's folder for skills, as the composer does for
 * its own provider, so roles from a folder no other surface has scanned still list.
 */
export function NewTaskStarterSkillScans(props: {
  readonly serverConfig: ServerConfig | null | undefined;
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
}) {
  if (props.cwd === "") return null;
  return (props.serverConfig?.providers ?? [])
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
export function newTaskStarterThreads(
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

/**
 * The role a new task starts as, above the composer: Thread, a skill's starter, or Open
 * dispatcher. A starter shows its description and visible fields, saved in the draft.
 */
export function NewTaskStarterBar(props: {
  readonly draftKey: string | null;
  readonly options: ReadonlyArray<ThreadStarterOption>;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly disabled: boolean;
  readonly onSelectWorkspace: (mode: "local" | "worktree") => void;
  readonly onOpenThread: (thread: EnvironmentThreadShell) => void;
}) {
  const gt = useGT();
  const draftStarter = useComposerDraft(props.draftKey).starter;
  const threads = newTaskStarterThreads(useThreadShells(), props.environmentId);
  const candidates = threadStarterCandidates(threads);
  const dispatcherId = threadsWithBadge(candidates, "dispatcher")[0]?.threadId;
  const dispatcher = threads.find((thread) => thread.id === dispatcherId);
  const option = props.options.find((entry) => entry.skillName === draftStarter?.skillName);
  // A role whose skill is not listed (yet) still shows, so it can be switched back to Thread.
  if (
    props.draftKey === null ||
    (props.options.length === 0 && dispatcher === undefined && draftStarter === undefined)
  ) {
    return null;
  }
  const draftKey = props.draftKey;
  const values = draftStarter?.values ?? {};
  const setValue = (fieldId: string, value: string) => {
    if (!draftStarter) return;
    updateComposerDraftSettings(draftKey, {
      starter: { ...draftStarter, values: { ...values, [fieldId]: value } },
    });
  };
  const choose = (event: string) => {
    if (event === OPEN_DISPATCHER) {
      if (dispatcher) props.onOpenThread(dispatcher);
      return;
    }
    if (event === THREAD_ROLE) {
      updateComposerDraftSettings(draftKey, { starter: undefined });
      return;
    }
    const picked = props.options.find((entry) => `role:skill:${entry.skillName}` === event);
    if (!picked) return;
    updateComposerDraftSettings(draftKey, {
      starter: {
        skillName: picked.skillName,
        values: threadStarterDefaults(picked.starter, candidates, props.projectId),
      },
    });
    props.onSelectWorkspace(picked.starter.workspace === "worktree" ? "worktree" : "local");
  };
  const roleActions: MenuAction[] = [
    {
      id: THREAD_ROLE,
      title: gt({ context: "new thread role, a plain thread" })`Thread`,
      image: "square.and.pencil",
      state: draftStarter ? "off" : "on",
    },
    ...props.options.map(({ skillName, starter }) => ({
      id: `role:skill:${skillName}`,
      title: starter.label,
      ...(starter.description ? { subtitle: starter.description } : {}),
      state: option?.skillName === skillName ? ("on" as const) : ("off" as const),
    })),
    ...(dispatcher
      ? [{ id: OPEN_DISPATCHER, title: gt`Open dispatcher`, image: "arrow.up.right" }]
      : []),
  ];
  const roleLabel =
    option?.starter.label ??
    draftStarter?.skillName ??
    gt({ context: "new thread role, a plain thread" })`Thread`;
  return (
    <View className="gap-1 px-2 pb-1">
      <View className="flex-row items-center gap-1">
        <Menu
          accessible
          accessibilityLabel={gt`Role: ${{ role: roleLabel }}`}
          accessibilityRole="button"
          actions={roleActions}
          onPressAction={({ nativeEvent }) => {
            if (!props.disabled) choose(nativeEvent.event);
          }}
        >
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <ComposerInlineControl
              static
              icon="person.crop.circle"
              label={roleLabel}
              disabled={props.disabled}
              suffix={
                option?.starter.badge ? <ThreadLabelBadge badge={option.starter.badge} /> : null
              }
            />
          </View>
        </Menu>
        {option?.starter.description ? (
          <Text className="min-w-0 shrink text-xs text-foreground-muted" numberOfLines={2}>
            {option.starter.description}
          </Text>
        ) : null}
      </View>
      {option
        ? option.starter.fields
            .filter((field) => field.hidden !== true)
            .map((field) => (
              <StarterFieldRow
                key={field.id}
                field={field}
                value={values[field.id] ?? ""}
                choices={threadStarterChoices(field, candidates, props.projectId)}
                disabled={props.disabled}
                onChange={(value) => setValue(field.id, value)}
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
  const gt = useGT();
  const { field } = props;
  const label = field.required === true ? `${field.label} *` : field.label;
  const picker = (current: string, actions: MenuAction[]) => (
    <Menu
      accessible
      accessibilityLabel={`${field.label}: ${current}`}
      accessibilityRole="button"
      actions={actions}
      onPressAction={({ nativeEvent }) => {
        if (!props.disabled)
          props.onChange(nativeEvent.event === NO_THREAD ? "" : nativeEvent.event);
      }}
    >
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <ComposerInlineControl static label={current} disabled={props.disabled} maxWidth="100%" />
      </View>
    </Menu>
  );
  return (
    <View className="min-h-11 flex-row items-center gap-2 px-2">
      <Text className="w-28 text-sm text-foreground-muted" numberOfLines={1}>
        {label}
      </Text>
      <View className="min-w-0 flex-1">
        {field.type === "text" ? (
          <TextInput
            accessibilityLabel={field.label}
            className="min-h-10 rounded-xl px-3 py-2 text-sm"
            editable={!props.disabled}
            placeholder={field.placeholder}
            value={props.value}
            onChangeText={props.onChange}
          />
        ) : field.type === "choice" ? (
          picker(
            field.options?.find((choice) => choice.value === props.value)?.label ?? props.value,
            (field.options ?? []).map((choice) => ({
              id: choice.value,
              title: choice.label,
              state: choice.value === props.value ? "on" : "off",
            })),
          )
        ) : (
          picker(
            props.choices.find((choice) => choice.threadId === props.value)?.title ??
              field.emptyLabel ??
              gt({ context: "no thread picked" })`None`,
            [
              {
                id: NO_THREAD,
                title: field.emptyLabel ?? gt({ context: "no thread picked" })`None`,
                state: props.value === "" ? "on" : "off",
              },
              ...props.choices.map((choice) => ({
                id: choice.threadId,
                title: choice.title,
                state: choice.threadId === props.value ? ("on" as const) : ("off" as const),
              })),
            ],
          )
        )}
      </View>
    </View>
  );
}
