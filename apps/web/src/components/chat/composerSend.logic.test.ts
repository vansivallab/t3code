import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { describe, expect, it } from "vite-plus/test";
import type { ComposerThreadDraftState } from "../../composerDraftStore";
import { threadContextRecord } from "@t3tools/shared/composerContextReferences";
import type { ThreadStarter } from "@t3tools/contracts/threadStarter";
import {
  composerDraftContentChanged,
  environmentsReadingEveryThread,
  multipleModelSendBlock,
  planStarterDraftSend,
  starterLaunchThread,
} from "./composerSend.logic";

const local = EnvironmentId.make("local");
const localThread = threadContextRecord(scopeThreadRef(local, ThreadId.make("a")), "Local");

it("detects draft edits during upload preparation without treating upload metadata as an edit", () => {
  const image = {
    type: "image" as const,
    id: "image",
    name: "a.png",
    mimeType: "image/png",
    sizeBytes: 1,
    previewUrl: "blob:image",
    file: new File(["before"], "a.png", { type: "image/png" }),
  };
  const draft: ComposerThreadDraftState = {
    prompt: "before",
    images: [image],
    files: [
      {
        type: "file",
        id: "file",
        name: "a.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1,
        file: null,
      },
    ],
    nonPersistedImageIds: [],
    persistedAttachments: [],
    terminalContexts: [],
    previewAnnotations: [],
    reviewComments: [],
    threadContexts: [],
    environmentContexts: [],
    replyTo: null,
    modelSelectionByProvider: {},
    activeProvider: null,
    runtimeMode: null,
    interactionMode: null,
  };
  expect(
    composerDraftContentChanged(draft, {
      ...draft,
      files: [{ ...draft.files[0]!, uploadedAttachmentId: "upload", uploadEnvironmentId: local }],
    }),
  ).toBe(false);
  expect(composerDraftContentChanged(draft, { ...draft, prompt: "after" })).toBe(true);
  expect(composerDraftContentChanged(draft, { ...draft, files: [] })).toBe(true);
  expect(composerDraftContentChanged(draft, { ...draft, threadContexts: [localThread] })).toBe(
    true,
  );
  expect(composerDraftContentChanged(draft, { ...draft, images: [{ ...image }] })).toBe(false);
  expect(
    composerDraftContentChanged(draft, {
      ...draft,
      images: [{ ...image, file: new File(["after"], "a.png", { type: "image/png" }) }],
    }),
  ).toBe(true);
});

describe("multipleModelSendBlock", () => {
  const ready = {
    selectionCount: 2,
    serverSupportsWorktreeBootstrap: true,
    isLocalDraftThread: true,
    isGitRepo: true,
    branch: "main",
  };

  it("lets a new Git draft with a branch and models start", () => {
    expect(multipleModelSendBlock(ready)).toBeNull();
  });

  it("asks for a server update before checking the draft", () => {
    expect(
      multipleModelSendBlock({
        ...ready,
        serverSupportsWorktreeBootstrap: false,
        isGitRepo: false,
      }),
    ).toBe("server-outdated");
  });

  it.each([
    { isLocalDraftThread: false },
    { isGitRepo: false },
    { branch: null },
    { selectionCount: 0 },
  ])("needs a new Git thread with a branch and models (%o)", (override) => {
    expect(multipleModelSendBlock({ ...ready, ...override })).toBe("needs-new-git-thread");
  });
});

describe("environmentsReadingEveryThread", () => {
  const remote = EnvironmentId.make("remote");
  const remoteThread = threadContextRecord(scopeThreadRef(remote, ThreadId.make("b")), "Remote");
  const readers = (
    threadContexts: ReadonlyArray<typeof localThread>,
    draftEnvironmentId: EnvironmentId,
    linked: ReadonlyArray<EnvironmentId>,
  ) =>
    environmentsReadingEveryThread({
      threadContexts,
      candidateEnvironmentIds: [local, remote],
      draftEnvironmentId,
      linkedEnvironments: new Map(linked.map((id) => [id, id])),
    });

  it("keeps only a machine holding every thread, even when the draft's machine links to it", () => {
    expect(readers([remoteThread], local, [remote])).toEqual([remote]);
  });

  it("counts the draft's machine through its links when the threads are split", () => {
    expect(readers([localThread, remoteThread], local, [remote])).toEqual([local]);
    expect(readers([localThread, remoteThread], local, [])).toEqual([]);
    expect(readers([localThread, remoteThread], remote, [])).toEqual([]);
  });
});

describe("starter draft send", () => {
  const starter: ThreadStarter = {
    version: 1,
    label: "Feature manager",
    badge: "FM",
    workspace: "worktree",
    title: "{{feature}}",
    group: "lead",
    fields: [
      { id: "feature", label: "Feature", type: "text", required: true },
      { id: "pm", label: "Project manager", type: "thread", threadBadge: "PM" },
    ],
    routeVia: "pm",
    message: "Build {{feature}} in {{project}} for {{pm}}: {{request}}",
  };
  const plan = (values: Record<string, string>, request = "Add retries") =>
    planStarterDraftSend({
      starter: { skillName: "fleet-feature-manager", starter, values },
      request,
      project: "t3code",
      projectPath: "/repo",
      baseBranch: "main",
      projectId: "project-1",
      candidates: [
        { threadId: "pm-1", title: "Sync engine", projectId: "project-1", label: { badge: "PM" } },
      ],
    });

  it("waits for required fields and a request", () => {
    expect(plan({ feature: " ", pm: "" })).toEqual({ kind: "missing-fields", fields: ["Feature"] });
    expect(plan({ feature: "Retries", pm: "" }, "  ")).toEqual({ kind: "missing-request" });
  });

  it("launches a lead thread with a fixed title and label", () => {
    const launch = plan({ feature: "Retries", pm: "" });
    expect(launch).toMatchObject({
      kind: "launch",
      title: "Retries",
      message: "Build Retries in t3code for : Add retries",
    });
    if (launch.kind !== "launch") throw new Error("expected a launch");
    expect(starterLaunchThread(launch, true, () => "group-1")).toEqual({
      title: "Retries",
      label: { badge: "FM" },
      group: { id: "group-1", name: "Retries" },
      groupLead: true,
    });
    // A machine with Thread groups off starts it ungrouped.
    expect(starterLaunchThread(launch, false, () => "group-1")).toEqual({
      title: "Retries",
      label: { badge: "FM" },
    });
  });

  it("routes through the picked thread, naming it by title", () => {
    expect(plan({ feature: "Retries", pm: "pm-1" })).toEqual({
      kind: "route",
      threadId: "pm-1",
      message: "Build Retries in t3code for Sync engine: Add retries",
    });
  });
});
