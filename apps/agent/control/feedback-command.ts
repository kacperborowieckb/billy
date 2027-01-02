import { Console, Data, Effect } from "effect";
import { Command, Flag } from "effect/cli";

import { feedbackOfOwners } from "./lab/feedback-of-owners.ts";
import { operatorGet, operatorPost } from "./operator-request.ts";
import {
  localWorkerUrl,
  operatorTokenFor,
  operatorTokenSource,
} from "./operator.ts";

class FeedbackCommandRefused extends Data.TaggedError(
  "FeedbackCommandRefused"
)<{ readonly message: string }> {}

const urlFlag = Flag.String("url").pipe(
  Flag.withDescription("The Worker URL"),
  Flag.withDefault(localWorkerUrl)
);

const ownerFlag = Flag.String("owner").pipe(
  Flag.withDescription("The Owner Id from feedback list")
);

const printAnswer = Effect.fnUntraced(function* printAnswer(
  response: Response
) {
  const text = yield* Effect.promise(() => response.text());
  if (response.status !== 200) {
    return yield* new FeedbackCommandRefused({
      message: `The Worker answered ${response.status}: ${text}`,
    });
  }
  yield* Console.log(JSON.stringify(JSON.parse(text), undefined, 2));
});

const feedbackList = Command.make("list", { url: urlFlag }, ({ url }) =>
  Effect.gen(function* feedbackListCommand() {
    const token = yield* operatorTokenFor(url);
    const feedback = yield* feedbackOfOwners({ workerUrl: url, token });
    yield* Console.log(JSON.stringify(feedback, undefined, 2));
  })
).pipe(
  Command.withDescription(
    `Print the feedback of all Owners as JSON, newest first: the words, and the attached runs. The first run is the one that the feedback is about. It is private chat text, so keep it out of the repository. ${operatorTokenSource}`
  )
);

const feedbackOpen = Command.make(
  "open",
  {
    owner: ownerFlag,
    run: Flag.String("run").pipe(
      Flag.withDescription("The id of an attached run from feedback list")
    ),
    url: urlFlag,
  },
  ({ owner, run, url }) =>
    Effect.gen(function* feedbackOpenCommand() {
      const token = yield* operatorTokenFor(url);
      yield* printAnswer(
        yield* operatorGet({
          workerUrl: url,
          path: "/operator/lab/run",
          token,
          query: { ownerId: owner, run },
        })
      );
    })
).pipe(
  Command.withDescription(
    `Print one attached run as JSON: the full request, each step, and what the Owner got. ${operatorTokenSource}`
  )
);

const feedbackClose = Command.make(
  "close",
  {
    owner: ownerFlag,
    feedback: Flag.String("feedback").pipe(
      Flag.withDescription("The feedbackId from feedback list")
    ),
    url: urlFlag,
  },
  ({ owner, feedback: feedbackId, url }) =>
    Effect.gen(function* feedbackCloseCommand() {
      const token = yield* operatorTokenFor(url);
      const query = new URLSearchParams({
        ownerId: owner,
        feedback: feedbackId,
      });
      yield* printAnswer(
        yield* operatorPost({
          workerUrl: url,
          path: `/operator/lab/feedback/close?${query}`,
          token,
          body: {},
        })
      );
    })
).pipe(
  Command.withDescription(
    `Delete one feedback when you are done with it. Its runs then follow the 30 days of Trace retention again. ${operatorTokenSource}`
  )
);

export const feedback = Command.make("feedback").pipe(
  Command.withDescription(
    "Read and close the feedback that Owners sent with /feedback"
  ),
  Command.withSubcommands([feedbackList, feedbackOpen, feedbackClose])
);
