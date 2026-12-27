import { useAtomValue } from "@effect/atom-react";
import { resolveProviderSkillsForCwd } from "@t3tools/client-runtime/providerSkills";
import {
  threadStarterOptions,
  type ThreadStarterOption,
} from "@t3tools/client-runtime/thread-starters";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Atom from "effect/reactivity/Atom";

import { useProject } from "../state/entities";
import { serverEnvironment } from "../state/server";
import { useProviderWorkspaceSnapshotRefresh } from "./chat/useProviderWorkspaceSnapshotRefresh";

const noProvidersAtom = Atom.make<ReadonlyArray<ServerProvider> | null>(null);
const NO_PROVIDERS: ReadonlyArray<ServerProvider> = [];

const usableProviders = (providers: ReadonlyArray<ServerProvider> | null) =>
  (providers ?? NO_PROVIDERS).filter((provider) => provider.enabled && provider.installed);

/**
 * The starters New thread offers for a project: one per skill across the machine's providers,
 * as the project's folder lists them. Mount `ThreadStarterSkillScans` while they show so a folder
 * that was never scanned lists its own skills.
 */
export function useThreadStarterOptions(
  projectRef: ScopedProjectRef | null,
): ReadonlyArray<ThreadStarterOption> {
  const project = useProject(projectRef);
  const providers = useAtomValue(
    projectRef === null
      ? noProvidersAtom
      : serverEnvironment.providersValueAtom(projectRef.environmentId),
  );
  if (project === null) return [];
  return threadStarterOptions(
    usableProviders(providers).map((provider) =>
      resolveProviderSkillsForCwd(provider, project.workspaceRoot),
    ),
  );
}

/** Asks each provider to scan the project's folder for skills, as the composer does. */
export function ThreadStarterSkillScans(props: { projectRef: ScopedProjectRef | null }) {
  const project = useProject(props.projectRef);
  const providers = useAtomValue(
    props.projectRef === null
      ? noProvidersAtom
      : serverEnvironment.providersValueAtom(props.projectRef.environmentId),
  );
  if (project === null) return null;
  return usableProviders(providers).map((provider) => (
    <ProviderSkillScan
      key={provider.instanceId}
      environmentId={project.environmentId}
      cwd={project.workspaceRoot}
      instanceId={provider.instanceId}
    />
  ));
}

function ProviderSkillScan(props: {
  environmentId: EnvironmentId;
  cwd: string;
  instanceId: ServerProvider["instanceId"];
}) {
  useProviderWorkspaceSnapshotRefresh({
    environmentId: props.environmentId,
    gitCwd: props.cwd,
    instanceId: props.instanceId,
  });
  return null;
}
