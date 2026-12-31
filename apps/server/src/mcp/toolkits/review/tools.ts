import { ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  OrchestratorMcpEnvironmentTarget,
  OrchestratorMcpFailure,
} from "@t3tools/contracts/orchestratorMcp";
import { ReviewMergeBase } from "@t3tools/contracts/review";
import * as Schema from "effect/Schema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as ReviewService from "../../../review/ReviewService.ts";
import * as VcsStatusBroadcaster from "../../../vcs/VcsStatusBroadcaster.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const ReviewDiscardFileTool = Tool.make("t3_review_discard_file", {
  description:
    "Discard one file's changes in a thread's checkout, back to HEAD, or to `mergeBase` to drop the branch's changes too. A file the base lacks is deleted. Cannot be undone. Omit `threadId` for this thread.",
  parameters: Schema.Struct({
    environmentId: OrchestratorMcpEnvironmentTarget,
    threadId: Schema.optional(ThreadId),
    path: Schema.NonEmptyString.annotate({ description: "Path from the repository root." }),
    previousPath: Schema.optional(
      Schema.NonEmptyString.annotate({ description: "For a rename, the old path." }),
    ),
    mergeBase: Schema.optional(
      ReviewMergeBase.annotate({
        description:
          "Commit the branch started from (`git merge-base`). Omit to discard only uncommitted changes.",
      }),
    ),
  }),
  success: Schema.Struct({}),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ProjectService.ProjectService,
    ReviewService.ReviewService,
    VcsStatusBroadcaster.VcsStatusBroadcaster,
  ],
})
  .annotate(Tool.Title, "Discard a file's changes")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, true)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

export const ReviewToolkit = Toolkit.make(ReviewDiscardFileTool);
