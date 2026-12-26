import { BrowserFailed } from "./browser-failed.ts";
import { installChromeScript } from "./chrome-scripts.ts";
import { machineSize, stopMachine } from "./computer-machine.ts";

export const baseImage = "cloudflare/debian-trixie";

const installTimeoutMillis = 4 * 60 * 1000;
const saveTimeoutMillis = 2 * 60 * 1000;
const inactivityTimeoutMillis = 5 * 60 * 1000;
const longestReason = 500;

const installChrome = async (container: Container) => {
  const process = await container.exec(["sh", "-c", installChromeScript], {
    stdout: "ignore",
    signal: AbortSignal.timeout(installTimeoutMillis),
  });
  const { exitCode, stderr } = await process.output();
  if (exitCode !== 0) {
    const reason = new TextDecoder().decode(stderr).trim();
    throw new BrowserFailed({
      reason: "engine_unavailable",
      detail: `Chrome could not be installed: ${reason.slice(-longestReason)}`,
    });
  }
};

const saveSnapshot = async (container: Container) => {
  const saved = await Promise.race([
    container.snapshotContainer({ name: "chrome" }),
    scheduler.wait(saveTimeoutMillis),
  ]);
  if (saved === undefined) {
    throw new BrowserFailed({
      reason: "engine_unavailable",
      detail: "Cloudflare did not save the machine with Chrome in time",
    });
  }
  return saved.id;
};

export const makeChromeSnapshot = async (container: Container) => {
  await stopMachine(container);
  try {
    container.start({
      image: baseImage,
      entrypoint: ["sleep", "infinity"],
      instance: machineSize,
      enableInternet: true,
    });
    await container.setInactivityTimeout(inactivityTimeoutMillis);
    await installChrome(container);
    return await saveSnapshot(container);
  } finally {
    await stopMachine(container);
  }
};
