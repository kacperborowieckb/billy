import { deviceAuthorizationOf } from "@repo/contracts/device-socket";
import type { DeviceCredential } from "@repo/contracts/device-socket";
import { revokeDevicePath } from "@repo/contracts/devices";
import { stopLiveViewPath, watchLiveViewPath } from "@repo/contracts/live-view";
import type { LiveView } from "@repo/contracts/live-view";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { deviceClient } from "./device-client.ts";
import { newCode, pair, pairedOwner } from "./device-requests.ts";
import { fakeApp } from "./fake-app-channel.ts";
import { resetJobModel } from "./fake-job-model.ts";
import { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import { resetFakes } from "./fakes.ts";
import {
  receivedForms,
  tap,
  waitFor,
  waitForJobEnd,
  waitForText,
} from "./form-card-flow.ts";
import {
  answerTo,
  askLiveView,
  endedText,
  isHeldAt,
  jobStatusOf,
  noSuchJob,
  notAllowed,
  shownJobId,
  startFlatsJob,
  startHeldForm,
  suspend,
  textInView,
  Viewer,
} from "./live-view-flow.ts";

const paths = [watchLiveViewPath, stopLiveViewPath];

beforeEach(() => {
  resetFakes();
  resetJobModel();
  fakeOwnerBrowser.reset();
});

afterEach(() => {
  resetJobModel();
  fakeOwnerBrowser.reset();
});

const deviceOf = async (ownerId: string) => await pair(await newCode(ownerId));

const viewerOn = (device: DeviceCredential) =>
  new Viewer(deviceAuthorizationOf(device));

const watchedFlatsJob = async (telegramUserId: number) => {
  const click = fakeOwnerBrowser.holdNext("Click");
  const ownerId = await startFlatsJob(telegramUserId);
  await isHeldAt(click);
  const device = await deviceOf(ownerId);
  return { click, ownerId, device, viewer: viewerOn(device) };
};

const revoke = async (device: DeviceCredential) => {
  const { status } = await askLiveView(
    revokeDevicePath,
    deviceAuthorizationOf(device),
    { deviceId: device.deviceId }
  );
  expect(status).toBe(200);
};

const seenPictureIdOf = (view: LiveView) =>
  view._tag === "Live" ? (view.picture?.pictureId ?? "") : "";

describe("The live view in the app", { timeout: 60_000 }, () => {
  it("names the job on the button Show me of the app", async () => {
    fakeApp.useMobileChannel();
    const { click, ownerId } = await watchedFlatsJob(1_300_001);
    const app = await deviceClient(ownerId);
    const { items } = await app.read({ _tag: "ReadNewest" });
    expect(
      items.flatMap((item) =>
        item._tag === "BillyText" ? (item.undoButtons ?? []) : []
      )
    ).toEqual([
      {
        receiptItemId: `b${shownJobId()}`,
        label: "Show me",
        watchedJobId: shownJobId(),
      },
    ]);
    click.release();
    await waitForText("One flat fits.");
  });

  it("follows the running task with the secret of the Device, and ends with the work", async () => {
    const { click, device, viewer } = await watchedFlatsJob(1_300_002);
    const first = await viewer.next();
    expect(first).toMatchObject({
      _tag: "Live",
      line: expect.stringMatching(
        /^I am on site\.test and I am clicking ".+"\.$/u
      ),
    });
    expect(textInView(first)).toContain("3000");
    const { body } = await answerTo(
      watchLiveViewPath,
      deviceAuthorizationOf(device),
      { jobId: viewer.jobId }
    );
    expect(body).not.toHaveProperty("watchPass");

    click.release();
    expect(await viewer.untilEnd()).toEqual({ _tag: "Ended", text: endedText });
    await waitForText("One flat fits.");
    expect(
      viewer.views.some((view) => textInView(view).includes("max-price=3000"))
    ).toBe(true);
  });

  it("asks more often than the limit of an address while the secret is right", async () => {
    const { click, device, viewer } = await watchedFlatsJob(1_300_003);
    const statuses = await Promise.all(
      Array.from({ length: 40 }, async () => {
        const { status } = await askLiveView(
          watchLiveViewPath,
          deviceAuthorizationOf(device),
          { jobId: viewer.jobId }
        );
        return status;
      })
    );
    expect(new Set(statuses)).toEqual(new Set([200]));
    click.release();
    await waitForText("One flat fits.");
  });

  it("stops the job as words do", async () => {
    const { click, ownerId, viewer } = await watchedFlatsJob(1_300_004);
    expect(await viewer.stop()).toBe("I stopped this work.");
    expect(await jobStatusOf(ownerId)).toBe("stopped");
    expect(await viewer.untilEnd()).toEqual({
      _tag: "Ended",
      text: "This work was stopped.",
    });
    click.release();
    await waitFor(() => expect(fakeOwnerBrowser.running).toBe(0));
  });

  it("says that Stop cannot take back a form on its way", async () => {
    const { ownerId, card } = await startHeldForm(1_300_005);
    const viewer = viewerOn(await deviceOf(ownerId));
    const click = fakeOwnerBrowser.holdNextSend("after_the_click");
    await tap(1_300_005, card);
    await isHeldAt(click);

    expect(await viewer.next()).toMatchObject({ hasSendStarted: true });
    expect(await viewer.stop()).toBe(
      "I stopped this work. The send of a form already started, and Stop cannot take it back."
    );
    expect(await jobStatusOf(ownerId)).toBe("stopped");
    click.release();
    await waitFor(() => expect(fakeOwnerBrowser.running).toBe(0));
    expect(receivedForms()).toHaveLength(1);
  });
});

describe("which Device can open the live view", { timeout: 60_000 }, () => {
  it("refuses a wrong secret, and gives the Device of another Owner the answer for no job", async () => {
    const { click, ownerId, device, viewer } = await watchedFlatsJob(1_300_006);
    const { device: other } = await pairedOwner(1_300_007);
    const wrong = { ...device, deviceSecret: other.deviceSecret };

    for (const path of paths) {
      expect(
        // oxlint-disable-next-line no-await-in-loop
        await answerTo(path, deviceAuthorizationOf(wrong), {
          jobId: viewer.jobId,
        })
      ).toEqual(notAllowed);
      for (const jobId of [viewer.jobId, crypto.randomUUID()]) {
        expect(
          // oxlint-disable-next-line no-await-in-loop
          await answerTo(path, deviceAuthorizationOf(other), { jobId })
        ).toEqual(noSuchJob);
      }
    }
    expect(await jobStatusOf(ownerId)).toBe("running");
    click.release();
    await waitForText("One flat fits.");
  });

  it.each([
    {
      name: "a revoked Device",
      telegramUserId: 1_300_008,
      end: (_ownerId: string, device: DeviceCredential) => revoke(device),
    },
    {
      name: "a suspended Owner",
      telegramUserId: 1_300_009,
      end: (ownerId: string) => suspend(ownerId),
    },
  ])(
    "gives $name nothing, also when the view already waits for a picture",
    async ({ telegramUserId, end }) => {
      const { click, ownerId, device, viewer } =
        await watchedFlatsJob(telegramUserId);
      const { jobId } = viewer;
      const waiting = answerTo(
        watchLiveViewPath,
        deviceAuthorizationOf(device),
        { jobId, seenPictureId: seenPictureIdOf(await viewer.next()) }
      );
      await scheduler.wait(300);
      await end(ownerId, device);

      expect(await waiting).toEqual(notAllowed);
      for (const path of paths) {
        expect(
          // oxlint-disable-next-line no-await-in-loop
          await answerTo(path, deviceAuthorizationOf(device), { jobId })
        ).toEqual(notAllowed);
      }
      click.release();
      await waitForJobEnd(ownerId);
    }
  );
});
