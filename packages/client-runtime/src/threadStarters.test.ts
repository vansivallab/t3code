import type { ServerProviderSkill } from "@t3tools/contracts/server";
import type { ThreadStarter } from "@t3tools/contracts/threadStarter";
import { describe, expect, it } from "vite-plus/test";

import {
  missingThreadStarterFields,
  planThreadStarter,
  renderThreadStarterTemplate,
  threadStarterChoices,
  threadStarterDefaults,
  threadStarterOptions,
  type ThreadStarterCandidate,
} from "./threadStarters.ts";

const pm: ThreadStarter = {
  version: 1,
  label: "Project manager",
  badge: "PM",
  workspace: "project",
  title: "{{title}}",
  group: "lead",
  fields: [
    { id: "title", label: "Title", type: "text", required: true },
    {
      id: "tracker",
      label: "Tracker",
      type: "choice",
      options: [
        { value: "beads", label: "Beads" },
        { value: "github", label: "GitHub Issues" },
      ],
    },
    {
      id: "dispatcher",
      label: "Dispatcher",
      type: "thread",
      threadBadge: "dispatcher",
      hidden: true,
    },
  ],
  message:
    "Project: {{title}} in {{project}}. Tracker: {{tracker}}.\nDispatcher: {{threadId:dispatcher}}\n\n{{request}}",
};

const fm: ThreadStarter = {
  version: 1,
  label: "Feature manager",
  badge: "FM",
  workspace: "worktree",
  fields: [
    {
      id: "reportsTo",
      label: "Reports to",
      type: "thread",
      threadBadge: "PM",
      sameProject: true,
      emptyLabel: "Nobody",
    },
  ],
  routeVia: "reportsTo",
  message: "Feature for {{reportsTo}}: {{request}}",
};

const candidates: ReadonlyArray<ThreadStarterCandidate> = [
  { threadId: "d1", title: "Dispatcher", projectId: null, label: { badge: "dispatcher" } },
  { threadId: "p1", title: "Todo CLI", projectId: "sandbox", label: { badge: "PM" } },
  { threadId: "p2", title: "Billing", projectId: "billing", label: { badge: "pm" } },
  { threadId: "p3", title: "Old", projectId: "sandbox", label: { badge: "PM" }, archived: true },
];

const context = {
  request: "  Build the todo CLI.  ",
  project: "fleet-sandbox",
  projectPath: "/work/fleet-sandbox",
  baseBranch: "main",
  projectId: "sandbox",
  candidates,
};

describe("threadStarterOptions", () => {
  it("keeps one starter per skill name, from enabled skills, in label order", () => {
    const skill = (name: string, starter?: ThreadStarter, enabled = true): ServerProviderSkill => ({
      name,
      path: `/skills/${name}/SKILL.md`,
      enabled,
      ...(starter ? { starter } : {}),
    });
    const options = threadStarterOptions([
      [skill("fleet-project-manager", pm), skill("plain")],
      [
        skill("fleet-project-manager", fm),
        skill("fleet-feature-manager", fm),
        skill("off", pm, false),
      ],
    ]);
    expect(options.map((option) => [option.skillName, option.starter.label])).toEqual([
      ["fleet-feature-manager", "Feature manager"],
      ["fleet-project-manager", "Project manager"],
    ]);
  });
});

describe("threadStarterChoices and defaults", () => {
  it("offers live threads with the badge, in the draft's project when asked", () => {
    expect(
      threadStarterChoices(fm.fields[0]!, candidates, "sandbox").map((c) => c.threadId),
    ).toEqual(["p1"]);
  });

  it("starts from defaults and picks hidden thread fields itself", () => {
    expect(threadStarterDefaults(pm, candidates, "sandbox")).toEqual({
      title: "",
      tracker: "beads",
      dispatcher: "d1",
    });
    expect(
      missingThreadStarterFields(pm, { title: " ", tracker: "beads" }, candidates, "sandbox"),
    ).toEqual(["title"]);
    // A required thread pick that is archived or in another project counts as missing.
    const required = { ...fm, fields: [{ ...fm.fields[0]!, required: true }] };
    expect(
      missingThreadStarterFields(required, { reportsTo: "p3" }, candidates, "sandbox"),
    ).toEqual(["reportsTo"]);
    expect(
      missingThreadStarterFields(required, { reportsTo: "p1" }, candidates, "sandbox"),
    ).toEqual([]);
    // A choice the starter no longer offers counts as none.
    const requiredChoice = { ...pm, fields: [{ ...pm.fields[1]!, required: true }] };
    expect(
      missingThreadStarterFields(requiredChoice, { tracker: "jira" }, candidates, "sandbox"),
    ).toEqual(["tracker"]);
  });
});

describe("planThreadStarter", () => {
  it("launches a lead with a fixed title and a rendered brief", () => {
    const plan = planThreadStarter(
      pm,
      { title: "Todo CLI", tracker: "github", dispatcher: "d1" },
      context,
    );
    expect(plan).toEqual({
      kind: "launch",
      title: "Todo CLI",
      message:
        "Project: Todo CLI in fleet-sandbox. Tracker: github.\nDispatcher: d1\n\nBuild the todo CLI.",
      envMode: "local",
      label: { badge: "PM" },
      leadsNewGroup: true,
    });
  });

  it("routes with its own message when the starter has one", () => {
    const routed = planThreadStarter(
      { ...fm, routeMessage: "Please plan: {{request}}" },
      { reportsTo: "p1" },
      context,
    );
    expect(routed).toEqual({
      kind: "route",
      threadId: "p1",
      message: "Please plan: Build the todo CLI.",
    });
  });

  it("sends to the picked thread instead of starting one", () => {
    expect(planThreadStarter(fm, { reportsTo: "p1" }, context)).toEqual({
      kind: "route",
      threadId: "p1",
      message: "Feature for Todo CLI: Build the todo CLI.",
    });
    const alone = planThreadStarter(fm, { reportsTo: "" }, context);
    expect(alone).toMatchObject({
      kind: "launch",
      title: "Build the todo CLI.",
      envMode: "worktree",
    });
  });

  it("launches instead of routing when the pick is no longer a valid choice", () => {
    // p2 is another project's PM, and p3 is archived: neither may receive the request.
    for (const stale of ["p2", "p3", "gone"]) {
      expect(planThreadStarter(fm, { reportsTo: stale }, context)).toMatchObject({
        kind: "launch",
      });
    }
  });

  it("never expands braces that came from a value", () => {
    expect(
      renderThreadStarterTemplate("{{title}} / {{request}}", pm, { title: "{{request}}" }, context),
    ).toBe("{{request}} / Build the todo CLI.");
  });
});
