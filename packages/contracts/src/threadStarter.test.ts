import { describe, expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";

import { ServerProviderSkill } from "./server.ts";

const skill = { name: "fleet-project-manager", path: "/skills/pm/SKILL.md", enabled: true };
const starter = {
  version: 1,
  label: "Project manager",
  workspace: "project",
  fields: [],
  message: "Plan {{request}}",
};

describe("ServerProviderSkill starter", () => {
  it("keeps the skill when a newer server sends a starter this client cannot read", () => {
    const decode = Schema.decodeUnknownSync(ServerProviderSkill);
    expect(decode({ ...skill, starter }).starter?.label).toBe("Project manager");
    const newer = decode({ ...skill, starter: { ...starter, version: 2, workspace: "cloud" } });
    expect(newer.name).toBe("fleet-project-manager");
    expect(newer.starter).toBeUndefined();
  });
});
