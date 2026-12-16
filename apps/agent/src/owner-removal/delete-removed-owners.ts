import { DateTime, Effect } from "effect";

import type { DeletionStep } from "../directory/deletion-steps.ts";
import { Directory } from "../directory/directory.ts";
import { forgetDevicesAndCloseSockets } from "../edge/device-management.ts";
import { ownerObjectPrefixOf } from "../file/file-object-key.ts";
import { deleteObjectsUnder } from "../file/file-objects.ts";
import type { OwnerId } from "../owner-id.ts";
import { deletePersonalAgent } from "./personal-agent-access.ts";

interface DeletionWork {
  readonly step: DeletionStep;
  readonly run: Effect.Effect<void, unknown, Directory>;
}

const deletionWorkOf = (
  env: Env,
  ownerId: OwnerId
): readonly DeletionWork[] => [
  { step: "devices", run: forgetDevicesAndCloseSockets(env, ownerId) },
  {
    step: "connected_services",
    run: Effect.tryPromise(() =>
      env.MCP_HUB.getByName(ownerId).removeOwnerStorage()
    ),
  },
  { step: "personal_agent", run: deletePersonalAgent(env, ownerId) },
  {
    step: "files",
    run: deleteObjectsUnder(env.FILES, ownerObjectPrefixOf(ownerId)),
  },
  {
    step: "directory",
    run: Directory.use((directory) => directory.deleteRemovedOwner(ownerId)),
  },
];

const deleteOwner = (env: Env, ownerId: OwnerId, now: string) =>
  Effect.forEach(
    deletionWorkOf(env, ownerId),
    ({ step, run }) =>
      run.pipe(
        Effect.tapCause((cause) =>
          Effect.logError(
            "The data of a removed Owner was not deleted; the next run tries again",
            { ownerId, step },
            cause
          ).pipe(
            Effect.andThen(
              Directory.use((directory) =>
                directory.recordFailedDeletion({ ownerId, step, now })
              ).pipe(
                Effect.tapCause((notRecorded) =>
                  Effect.logError(
                    "The failed deletion is not in the invite list",
                    { ownerId, step },
                    notRecorded
                  )
                )
              )
            )
          )
        )
      ),
    { discard: true }
  ).pipe(Effect.ignoreCause);

export const deleteRemovedOwners = Effect.fnUntraced(
  function* deleteRemovedOwners(env: Env, at: DateTime.Utc) {
    const directory = yield* Directory;
    const now = DateTime.formatIso(at);
    const ownerIds = yield* directory.startDueDeletions(now);
    yield* Effect.forEach(
      ownerIds,
      (ownerId) => deleteOwner(env, ownerId, now),
      { discard: true }
    );
  }
);
