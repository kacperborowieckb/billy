import { Layer } from "effect";

import { BackgroundJob as LiveBackgroundJob } from "../src/background-job/background-job-workflow.ts";
import { ModelRetryDelay } from "../src/model-gateway/model-call-policy.ts";
import { ModelGateway } from "../src/model-gateway/model-gateway.ts";
import { fakeModelProvider } from "./fake-model-provider.ts";

const fakeJobTurnModels = ModelGateway.layer.pipe(
  Layer.provide(Layer.succeed(ModelRetryDelay, 1)),
  Layer.provide(fakeModelProvider)
);

const useFakeJobTurnModels = () => fakeJobTurnModels;

export class BackgroundJob extends LiveBackgroundJob {
  protected override readonly jobTurnModels = useFakeJobTurnModels;
}
