import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as ProjectService from "../../../project/ProjectService.ts";
import * as ReviewService from "../../../review/ReviewService.ts";
import * as VcsStatusBroadcaster from "../../../vcs/VcsStatusBroadcaster.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { readThread, unavailable } from "../../threadAccess.ts";
import { ReviewToolkit } from "./tools.ts";

export const layer = McpToolAccess.toLayer(ReviewToolkit, {
  t3_review_discard_file: McpToolAccess.writesThreads(
    (input) => [input.threadId],
    ({ threadId, path, previousPath, mergeBase }) =>
      Effect.gen(function* () {
        const scope = yield* McpInvocationContext.McpInvocationContext;
        if (!scope.capabilities.has("worktree"))
          return yield* new OrchestratorMcpFailure({
            code: "capability_denied",
            message: "This credential cannot change checkouts.",
          });
        const {
          projection: { thread },
        } = yield* readThread(threadId);
        const projects = yield* ProjectService.ProjectService;
        const project = yield* projects
          .getById(thread.projectId)
          .pipe(Effect.mapError(unavailable));
        if (Option.isNone(project))
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "The project was not found.",
          });
        const cwd = thread.worktreePath ?? project.value.workspaceRoot;
        const file = { cwd, path, previousPath: previousPath ?? null };
        const review = yield* ReviewService.ReviewService;
        yield* review
          .discardFileChanges(
            mergeBase === undefined
              ? { ...file, sourceKind: "working-tree" }
              : { ...file, sourceKind: "branch-range", mergeBase },
          )
          .pipe(
            Effect.mapError(
              (error) =>
                new OrchestratorMcpFailure({
                  code: "orchestration_error",
                  message:
                    "detail" in error && typeof error.detail === "string"
                      ? error.detail
                      : error.message,
                }),
            ),
          );
        const status = yield* VcsStatusBroadcaster.VcsStatusBroadcaster;
        yield* status.refreshStatus(cwd).pipe(Effect.ignoreCause({ log: true }), Effect.forkDetach);
        return {};
      }),
    { fullAccessTo: "discard file changes" },
  ),
});
