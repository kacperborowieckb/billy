import type { FakeImage } from "../fake-cloudflare/account-contents.ts";
import type { WranglerAnswer } from "./fake-wrangler.ts";

export const taggedFakeImageOf = (reference: string): FakeImage => {
  const [repository = "", tag = ""] =
    reference.split("/").at(-1)?.split(":") ?? [];
  return { repository, tag };
};

const done: WranglerAnswer = { exitCode: 0, output: "" };

const failed = (output: string): WranglerAnswer => ({ exitCode: 1, output });

export const createFakeDocker = () => {
  const commands: string[] = [];
  const localImages = new Set<string>();
  let isRunning = false;
  let buildFailure: string | undefined;

  const answers: Readonly<
    Record<string, (args: readonly string[]) => WranglerAnswer>
  > = {
    info: () => done,
    build: (args) => {
      if (buildFailure !== undefined) {
        return failed(buildFailure);
      }
      localImages.add(args[args.indexOf("--tag") + 1] ?? "");
      return done;
    },
    image: (args) =>
      localImages.delete(args.at(-1) ?? "") ? done : failed("No such image"),
  };

  return {
    commands: commands as readonly string[],
    localImages: localImages as ReadonlySet<string>,
    start: () => {
      isRunning = true;
    },
    stop: () => {
      isRunning = false;
    },
    failBuilds: (output: string | undefined) => {
      buildFailure = output;
    },
    answer: (args: readonly string[]): WranglerAnswer => {
      const [command = ""] = args;
      commands.push(command);
      return isRunning
        ? (answers[command]?.(args) ?? failed("unknown command"))
        : failed("Cannot connect to the Docker daemon");
    },
  };
};
