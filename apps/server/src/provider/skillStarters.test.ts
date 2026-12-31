import * as NodeServices from "@effect/platform-node/NodeServices";
import type { ServerProviderSkill } from "@t3tools/contracts/server";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { attachSkillStarters } from "./skillStarters.ts";

const starter = {
  version: 1,
  label: "Project manager",
  badge: "PM",
  workspace: "project",
  group: "lead",
  fields: [{ id: "title", label: "Title", type: "text", required: true }],
  message: "You are the project manager for {{title}}.\n\n{{request}}",
};

describe("attachSkillStarters", () => {
  it.layer(NodeServices.layer)((it) => {
    it.effect("reads a valid starter, skips a broken one and leaves file-less skills alone", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-skill-starters-" });
        const skill = (name: string): ServerProviderSkill => ({
          name,
          path: path.join(root, name, "SKILL.md"),
          enabled: true,
        });
        for (const name of ["pm", "broken", "plain"]) {
          yield* fs.makeDirectory(path.join(root, name));
          yield* fs.writeFileString(path.join(root, name, "SKILL.md"), `---\nname: ${name}\n---\n`);
        }
        yield* fs.writeFileString(
          path.join(root, "pm", "t3-starter.json"),
          JSON.stringify(starter),
        );
        yield* fs.writeFileString(
          path.join(root, "broken", "t3-starter.json"),
          JSON.stringify({ ...starter, routeVia: "missing" }),
        );

        const { skills } = yield* attachSkillStarters({
          skills: [
            skill("pm"),
            skill("broken"),
            skill("plain"),
            {
              name: "agent",
              path: "acp://skill/agent",
              enabled: true,
            } satisfies ServerProviderSkill,
          ],
        });

        expect(skills.map((entry) => [entry.name, entry.starter?.label ?? null])).toEqual([
          ["pm", "Project manager"],
          ["broken", null],
          ["plain", null],
          ["agent", null],
        ]);
      }),
    );
  });
});
