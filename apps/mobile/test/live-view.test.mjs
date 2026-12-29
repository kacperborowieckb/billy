import "./load-screens.mjs";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { deviceAuthorizationOf } from "@repo/contracts/device-socket";
import { stopLiveViewPath, watchLiveViewPath } from "@repo/contracts/live-view";
import { act, createElement } from "react";
import { create } from "react-test-renderer";

import { phoneDatabase, phoneOf } from "./phone-database.mjs";
import { phoneState } from "./phone-parts.mjs";

const { default: LiveViewScreen } = await import("../app/live/[job].tsx");
const { UndoButtons } = await import("../src/chat/undo-buttons.tsx");

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const jobId = "7b0f1c52-6a0e-4d53-9f0e-0b1f4a6f2c11";

const pairing = {
  instanceUrl: "https://edge.test",
  deviceId: "AAAAAAAAAAAAAAAAAAAAAA",
  deviceSecret: "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
};

const lostText = "Connection lost. I connect again…";
const sendStartedNote =
  "The send of the form already started. Stop cannot take it back.";

const pictureOf = (number) => btoa(`picture-${number}`);

const live = (number, more = {}) => ({
  _tag: "Live",
  line: `I am on site.test and I do step ${number}.`,
  hasSendStarted: false,
  picture: {
    pictureId: `id-${number}`,
    takenAtMillis: 1,
    jpegBase64: pictureOf(number),
  },
  ...more,
});

const noBrowser = {
  _tag: "NoBrowser",
  text: "I work on the flats.",
  hasSendStarted: false,
};

const ended = { _tag: "Ended", text: "This work ended." };

const billy = { asked: [], view: noBrowser, stop: undefined, held: undefined };

const realFetch = globalThis.fetch;

const watchAnswer = async (seenPictureId) => {
  await wait(10);
  const { view, held } = billy;
  await held;
  if (view === "lost") {
    throw new TypeError("Network request failed");
  }
  if (typeof view === "number") {
    return Response.json({ refusal: "not_allowed" }, { status: view });
  }
  if (view.picture === undefined || view.picture.pictureId !== seenPictureId) {
    return Response.json({ view });
  }
  const { jpegBase64: _seen, ...picture } = view.picture;
  return Response.json({ view: { ...view, picture } });
};

const answerApp = async (url, { headers, body }) => {
  const { pathname } = new URL(url);
  const request = JSON.parse(body);
  billy.asked.push({
    pathname,
    authorization: headers.Authorization,
    request,
  });
  if (pathname === stopLiveViewPath) {
    if (billy.stop === undefined) {
      throw new TypeError("Network request failed");
    }
    return Response.json({ text: billy.stop });
  }
  return await watchAnswer(request.seenPictureId);
};

let screen;

beforeEach(() => {
  Object.assign(billy, {
    asked: [],
    view: noBrowser,
    stop: undefined,
    held: undefined,
  });
  phoneState.pairing = { status: "paired", pairing };
  phoneState.jobId = jobId;
  phoneState.spoken = [];
  phoneState.pictureLoads = "loaded";
  globalThis.fetch = answerApp;
});

afterEach(async () => {
  await act(() => screen?.unmount());
  screen = undefined;
  globalThis.fetch = realFetch;
});

const openView = async (view) => {
  billy.view = view;
  await act(() => {
    screen = create(createElement(LiveViewScreen));
  });
};

const textsOnScreen = () =>
  screen.root.findAllByType("Text").map(({ props }) => props.children);

const eventually = async (isTrue, millis = 3000) => {
  const until = Date.now() + millis;
  while (!isTrue() && Date.now() < until) {
    // oxlint-disable-next-line no-await-in-loop
    await act(() => wait(20));
  }
  assert.ok(isTrue(), JSON.stringify(textsOnScreen()));
};

const shows = (text, millis) =>
  eventually(() => textsOnScreen().includes(text), millis);

const picture = () => screen.root.findAllByType("Image")[0]?.props;

const showsPicture = (number) =>
  eventually(() => picture()?.source.uri.endsWith(pictureOf(number)));

const stage = () => screen.root.findByType("ScrollView");

const stopButton = () => screen.root.findAllByType("Button")[0]?.props;

const press = async (button) => {
  await act(() => button.onPress());
};

const changeAppState = async (state) => {
  await act(() => phoneState.changeAppState(state));
};

const watchRequests = () =>
  billy.asked.filter(({ pathname }) => pathname === watchLiveViewPath);

test("the view shows each new picture of the page with the line about the step", async () => {
  await openView(live(1));
  await showsPicture(1);
  await shows("Live");
  await shows("I am on site.test and I do step 1.");

  billy.view = live(2);
  await showsPicture(2);
  await shows("I am on site.test and I do step 2.");

  const [first, ...later] = watchRequests();
  assert.deepEqual(first, {
    pathname: watchLiveViewPath,
    authorization: deviceAuthorizationOf(pairing),
    request: { jobId },
  });
  assert.ok(later.some(({ request }) => request.seenPictureId === "id-1"));
});

test("the Owner can zoom in to read, and a new picture keeps the zoom", async () => {
  await openView(live(1));
  await showsPicture(1);
  await act(() => {
    stage().props.onLayout({
      nativeEvent: { layout: { width: 390, height: 600 } },
    });
  });
  const zoomArea = stage();
  const { minimumZoomScale, maximumZoomScale } = zoomArea.props;
  const { style } = picture();
  assert.equal(minimumZoomScale, 1);
  assert.ok(maximumZoomScale > 1366 / 390, String(maximumZoomScale));
  assert.equal(style[0].width, 390);
  assert.equal(picture().allowDownscaling, false);

  billy.view = live(2);
  await showsPicture(2);

  assert.equal(stage(), zoomArea);
  assert.equal(stage().props.maximumZoomScale, maximumZoomScale);
  assert.equal(stage().props.zoomScale, undefined);
  assert.deepEqual(picture().style, style);
});

test("a view that opens before the browser becomes live by itself, and says when the work ended", async () => {
  await openView(noBrowser);
  await shows("I work on the flats.");
  assert.equal(picture(), undefined);

  billy.view = live(1);
  await showsPicture(1);
  assert.ok(!textsOnScreen().includes("I work on the flats."));

  billy.view = ended;
  await shows("This work ended.");
  await shows("Ended");
  assert.equal(picture(), undefined);
  assert.equal(stopButton(), undefined);
  const requests = billy.asked.length;
  await act(() => wait(1200));
  assert.equal(billy.asked.length, requests);
});

test("Stop ends the job and says what happened, also after the send of a form started", async () => {
  await openView(live(1, { hasSendStarted: true }));
  await shows(sendStartedNote);

  await press(stopButton());
  await shows(`${sendStartedNote} I could not stop it. Try again.`);

  billy.stop =
    "I stopped this work. The send of a form already started, and Stop cannot take it back.";
  await press(stopButton());
  await shows(billy.stop);
  assert.equal(stopButton(), undefined);
  assert.deepEqual(
    billy.asked.find(({ pathname }) => pathname === stopLiveViewPath),
    {
      pathname: stopLiveViewPath,
      authorization: deviceAuthorizationOf(pairing),
      request: { jobId },
    }
  );
});

test("a refused Device loses the picture, and the view ends", async () => {
  await openView(live(1));
  await showsPicture(1);
  billy.view = 401;
  await shows("This view does not open on this iPhone.");
  assert.equal(picture(), undefined);
  assert.equal(stopButton(), undefined);
});

test("the end of the pairing closes the view and asks nothing more", async () => {
  await openView(live(1));
  await showsPicture(1);
  phoneState.pairing = { status: "unpaired" };
  await act(() => screen.update(createElement(LiveViewScreen)));
  assert.equal(screen.root.findByType("Redirect").props.href, "/connect");
  await act(() => wait(100));
  const requests = billy.asked.length;
  await act(() => wait(300));
  assert.equal(billy.asked.length, requests);
});

const isPictureOld = () => picture()?.style[1].opacity < 1;

test("an old picture does not look live after a lost connection, and the view connects again by itself", async () => {
  await openView(live(1));
  await shows("Live");
  assert.equal(isPictureOld(), false);
  billy.view = "lost";
  await shows(lostText);
  assert.equal(isPictureOld(), true);

  billy.view = live(2);
  await showsPicture(2);
  await shows("Live");
  assert.equal(isPictureOld(), false);
});

test("an old picture does not look live when the app comes back from the background", async () => {
  await openView(live(1));
  await shows("Live");

  await changeAppState("inactive");
  await shows(lostText, 0);
  await changeAppState("background");
  await act(() => wait(200));
  assert.equal(isPictureOld(), true);
  const requests = billy.asked.length;
  await act(() => wait(300));
  assert.equal(billy.asked.length, requests);

  billy.view = "lost";
  await changeAppState("active");
  await act(() => wait(100));
  await shows(lostText, 0);
  billy.view = live(2);
  await showsPicture(2);
  await shows("Live");
  assert.equal(watchRequests()[requests].request.seenPictureId, undefined);
});

test("a picture from before the background does not show as live after it", async () => {
  await openView(live(1));
  await shows("Live");
  const late = Promise.withResolvers();
  Object.assign(billy, { view: live(2), held: late.promise });
  await act(() => wait(50));

  await changeAppState("background");
  Object.assign(billy, { view: live(3), held: wait(300) });
  await changeAppState("active");
  late.resolve();
  await act(() => wait(100));
  assert.ok(picture().source.uri.endsWith(pictureOf(1)));
  assert.equal(isPictureOld(), true);

  await showsPicture(3);
  await shows("Live");
});

test("the old picture does not look live until the new one is on the screen, or when it fails", async () => {
  await openView(live(1));
  await shows("Live");
  await changeAppState("background");
  phoneState.pictureLoads = "never";
  billy.view = live(2);
  await changeAppState("active");
  await showsPicture(2);
  await act(() => picture().onLoad({ source: { width: 1366, height: 768 } }));
  await act(() => wait(100));
  await shows(lostText, 0);
  assert.equal(isPictureOld(), true);

  await act(() => picture().onError({ error: "The picture is broken" }));
  assert.equal(picture(), undefined);
  await shows(lostText, 0);

  phoneState.pictureLoads = "loaded";
  await showsPicture(2);
  await shows("Live");
  assert.equal(isPictureOld(), false);
});

test("the same picture is live again after the background", async () => {
  await openView(live(1));
  await shows("Live");
  await changeAppState("background");
  await shows(lostText, 0);
  await changeAppState("active");
  await shows("Live");
  assert.ok(picture().source.uri.endsWith(pictureOf(1)));
  assert.equal(isPictureOld(), false);
});

test("VoiceOver reads the state, the line, and the picture, and Stop has its name", async () => {
  await openView(live(1));
  await shows("Live");
  const { accessible, accessibilityRole, accessibilityLabel } = picture();
  assert.deepEqual(
    { accessible, accessibilityRole, accessibilityLabel },
    {
      accessible: true,
      accessibilityRole: "image",
      accessibilityLabel: "The page that Billy has open",
    }
  );
  for (const { props } of screen.root.findAllByType("Text")) {
    assert.notEqual(props.accessible, false);
    assert.notEqual(props.allowFontScaling, false);
  }
  assert.equal(stopButton().label, "Stop");
  assert.equal(phoneState.spoken.at(-1), "Live");

  billy.view = "lost";
  await shows(lostText);
  assert.equal(phoneState.spoken.at(-1), lostText);
});

const showMeMessage = (button) => ({
  id: "i1",
  undoButtons: [{ receiptItemId: `b${jobId}`, label: "Show me", ...button }],
});

const tapShowMe = async (button) => {
  const taps = [];
  await act(() => {
    screen = create(
      createElement(UndoButtons, {
        message: showMeMessage(button),
        undo: {
          presses: [],
          onUndo: (...pressed) => taps.push(["press", ...pressed]),
          onWatch: (...watched) => taps.push(["watch", ...watched]),
        },
      })
    );
  });
  await press(screen.root.findByType("Pressable").props);
  return taps;
};

test("Show me opens the view of its job, and the button of an earlier message still asks for one picture", async () => {
  assert.deepEqual(await tapShowMe({ watchedJobId: jobId }), [
    ["watch", jobId],
  ]);
  assert.deepEqual(await tapShowMe({}), [["press", "i1", `b${jobId}`]]);
});

test("the phone cache holds no picture after a view", async () => {
  const openDatabase = phoneDatabase();
  await phoneOf(openDatabase, new Date())(pairing.deviceId);
  await openView(live(1));
  await showsPicture(1);
  billy.view = live(2);
  await showsPicture(2);
  assert.equal(picture().cachePolicy, "none");

  const database = await openDatabase();
  const tables = await database.getAllAsync(
    "SELECT name FROM sqlite_master WHERE type = 'table'"
  );
  assert.ok(tables.length > 0);
  const rows = await Promise.all(
    tables.map(({ name }) => database.getAllAsync(`SELECT * FROM ${name}`))
  );
  for (const number of [1, 2]) {
    assert.ok(!JSON.stringify(rows).includes(pictureOf(number)));
  }
});
