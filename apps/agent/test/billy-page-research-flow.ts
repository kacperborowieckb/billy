import { validTelegramLogin } from "@repo/billy-page/bench/telegram-login";
import type { UpdatePageAnswer } from "@repo/contracts/billy-page";
import { pageIdParameter, updatePagePath } from "@repo/contracts/billy-page";

import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import { billyPagesToolName } from "../src/billy-page/billy-page-values.ts";
import { runBrowserTaskToolName } from "../src/browser-task/browser-task-names.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import {
  cardsShown,
  lastValuesOf,
  loginOf,
  openRequest,
  pageCards,
} from "./billy-page-flow.ts";
import { scriptJobModel } from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { scriptModel } from "./fakes.ts";
import { finishJob, flatsUrl, handsOver } from "./job-start-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

export const researchRequest = "Compare the flats near the park on a page";

export const foundLink = "https://found.example/1";

export const oldFlats = {
  flats: [{ name: "Flat by the park", price: 2800, url: foundLink }],
};

export const newFlats = {
  flats: [{ name: "Flat by the river", price: 2600, url: foundLink }],
};

const researchLayout =
  '<h1>Flats</h1><billy-table of="found.flats" label="Flats"><billy-column of="name" label="Name"></billy-column><billy-column of="price" label="Price"></billy-column></billy-table>';

export const searches: ScriptedJobStep = {
  callTool: searchWebToolName,
  input: { query: "flats near the park" },
};

export const makesResearchPage = (
  data: object = oldFlats,
  {
    sources = [],
    layout = researchLayout,
    servicesLeftOut = [],
  }: {
    readonly sources?: readonly object[];
    readonly layout?: string;
    readonly servicesLeftOut?: readonly object[];
  } = {}
): ScriptedJobStep => ({
  callTool: billyPagesToolName,
  input: {
    op: "make",
    request: researchRequest,
    name: "Flats",
    locale: "en-GB",
    layout,
    servicesLeftOut,
    sources: [
      { kind: "research", name: "found", label: "What I found", data },
      ...sources,
    ],
  },
});

export const givesNewResult = (data: object = newFlats): ScriptedJobStep => ({
  callTool: billyPagesToolName,
  input: { op: "update", data },
});

export const madePage = "The page compares the flats.";

export const startsJob = async (
  userId: number,
  steps: readonly ScriptedJobStep[],
  text = researchRequest
) => {
  scriptJobModel(steps);
  scriptModel([handsOver, { say: "I am on it." }]);
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
};

export const pageIdOfLastCard = () =>
  new URL(
    pageCards().at(-1)?.buttons?.[0]?.web_app?.url ?? ""
  ).searchParams.get(pageIdParameter) ?? "";

export const pageOfJob = async (
  userId: number,
  steps: readonly ScriptedJobStep[] = [
    searches,
    makesResearchPage(),
    finishJob(madePage),
  ]
) => {
  const before = pageCards().length;
  await startsJob(userId, steps);
  await cardsShown(before + 1);
  return pageIdOfLastCard();
};

export const askUpdate = async (userId: number, pageId: string) =>
  openRequest(await validTelegramLogin(loginOf(userId)), updatePagePath, {
    pageId,
  });

export const tapUpdate = async (userId: number, pageId: string) => {
  const response = await askUpdate(userId, pageId);
  const { update } = await response.json<UpdatePageAnswer>();
  return update;
};

export const shownResult = async (userId: number, pageId: string) => {
  const { drawing, update } = await lastValuesOf(userId, pageId);
  const { data, readAt } = drawing.sources["found"] ?? {};
  return { data, readAt, update };
};

export const picturePageSteps = (
  sources: readonly object[] = []
): readonly ScriptedJobStep[] => [
  {
    callTool: runBrowserTaskToolName,
    input: {
      goal: "Show the flats",
      startUrl: flatsUrl,
      locale: "en-GB",
      pictures: "asked",
    },
  },
  {
    callTool: "finish",
    input: { result: "found", quotes: [], show: "The flats" },
  },
  makesResearchPage(
    { flats: [{ name: "Flat by the park", photo: { picture: 1 } }] },
    {
      layout:
        '<h1>Flats</h1><article data-each="flat in found.flats"><h2>{{flat.name}}</h2><billy-picture of="flat.photo" alt="The flat"></billy-picture></article>',
      sources,
    }
  ),
  {
    callTool: finishJobToolName,
    input: { result: madePage, leaveOutPictures: true },
  },
];
