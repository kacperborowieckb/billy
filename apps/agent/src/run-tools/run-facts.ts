export type RunStarter = "owner" | "billy";

export type OwnerPresence =
  | "in the chat"
  | "wrote a message"
  | "tapped a card"
  | "tapped a card of a job";

export type StepLoop = "Background Job" | "Part";

export const readAreas = [
  "Notes",
  "files",
  "Routines",
  "Schedules",
  "record queries",
  "connected services",
  "web pages",
  "goals",
  "watches",
  "Stored Scripts",
  "pages",
  "Background Jobs",
  "Work Logs",
  "settings",
  "changes and Grants",
] as const;

export type ReadArea = (typeof readAreas)[number];

export const changeAreas = [
  "new Notes",
  "kept Notes",
  "Open Loops",
  "new Schedules",
  "kept Schedules",
  "draft Tracker entries",
  "Routines",
  "new watches",
  "kept watches",
  "Stored Scripts",
  "pages",
  "goals",
  "settings",
  "profile and style",
  "connected services",
  "connections and devices",
  "Grants",
  "Proposals",
  "earlier changes",
  "stored records for good",
  "chat signals",
  "job files",
  "Work Logs",
  "Background Jobs",
] as const;

export type ChangeArea = (typeof changeAreas)[number];

export interface RunFacts {
  readonly startedBy: RunStarter;
  readonly owner: readonly OwnerPresence[];
  readonly reads: readonly ReadArea[];
  readonly changes: readonly ChangeArea[];
  readonly hasMinutes: boolean;
  readonly startsWork: boolean;
  readonly hasWorkLog?: true;
  readonly forGoal?: true;
  readonly sendsPictures?: boolean;
  readonly preparesForms?: boolean;
  readonly leavesOutResults?: boolean;
  readonly steps?: StepLoop;
}

const alone = {
  owner: [],
  hasMinutes: false,
  startsWork: false,
} as const;

const inTheChat = {
  startedBy: "owner",
  reads: readAreas,
  changes: changeAreas,
  hasMinutes: false,
} as const;

const withNoTools = (startedBy: RunStarter): RunFacts => ({
  ...alone,
  startedBy,
  reads: [],
  changes: [],
});

const askedEarlier = {
  ...alone,
  startedBy: "billy",
  reads: [
    "Notes",
    "files",
    "Routines",
    "Schedules",
    "record queries",
    "connected services",
    "web pages",
  ],
  changes: ["connected services", "Proposals"],
} as const satisfies RunFacts;

const mayStartAJob = {
  ...askedEarlier,
  startsWork: true,
  hasWorkLog: true,
} as const satisfies RunFacts;

const job = {
  owner: [],
  startedBy: "owner",
  reads: [
    "Notes",
    "files",
    "record queries",
    "connected services",
    "web pages",
    "watches",
    "pages",
  ],
  changes: [
    "new Notes",
    "Open Loops",
    "new Schedules",
    "draft Tracker entries",
    "new watches",
    "connected services",
    "job files",
    "pages",
  ],
  hasMinutes: true,
  startsWork: false,
  sendsPictures: true,
  preparesForms: true,
  steps: "Background Job",
} as const satisfies RunFacts;

const lookWithoutWeb = {
  ...alone,
  startedBy: "billy",
  reads: ["Notes", "record queries", "connected services"],
  changes: [],
} as const satisfies RunFacts;

const ownJob = {
  ...job,
  startedBy: "billy",
  hasWorkLog: true,
} as const satisfies RunFacts;

const withoutPages = <Area extends ReadArea | ChangeArea>(
  areas: readonly Area[]
) => areas.filter((area) => area !== "pages");

const goalFormErrand = {
  ...ownJob,
  reads: withoutPages<ReadArea>(ownJob.reads),
  changes: withoutPages<ChangeArea>(ownJob.changes),
  sendsPictures: false,
} as const satisfies RunFacts;

const goalResearch = {
  ...goalFormErrand,
  forGoal: true,
} as const satisfies RunFacts;

const goalDraft = {
  ...goalResearch,
  preparesForms: false,
  reads: ["Notes", "files", "record queries", "connected services", "watches"],
} as const satisfies RunFacts;

export const runFacts = {
  ownerMessage: {
    ...inTheChat,
    owner: ["in the chat", "wrote a message"],
    startsWork: true,
  },
  afterTap: { ...inTheChat, owner: ["in the chat"], startsWork: false },
  approvedCall: {
    ...inTheChat,
    owner: ["in the chat", "tapped a card"],
    startsWork: false,
  },
  scheduledTask: mayStartAJob,
  trigger: mayStartAJob,
  followUp: {
    ...alone,
    startedBy: "billy",
    reads: [
      "Notes",
      "files",
      "Schedules",
      "record queries",
      "connected services",
      "web pages",
    ],
    changes: ["Open Loops", "new Schedules", "connected services", "Proposals"],
  },
  coaching: {
    ...alone,
    startedBy: "billy",
    reads: ["Routines"],
    changes: [],
  },
  quietLook: {
    ...lookWithoutWeb,
    reads: [...lookWithoutWeb.reads, "web pages"],
  },
  firstLook: {
    ...alone,
    startedBy: "owner",
    reads: ["connected services"],
    changes: ["Proposals"],
  },
  quietLookWithoutWeb: lookWithoutWeb,
  job,
  ownJob,
  part: {
    ...alone,
    startedBy: "owner",
    reads: ["web pages"],
    changes: [],
    hasMinutes: true,
    sendsPictures: true,
    steps: "Part",
  },
  goalResearch,
  goalFormErrand,
  goalDraft,
  reminder: withNoTools("owner"),
  checkIn: withNoTools("billy"),
  nightReview: withNoTools("billy"),
  storedScript: {
    ...alone,
    startedBy: "billy",
    reads: ["connected services"],
    changes: ["connected services"],
  },
  messageAfterLook: withNoTools("billy"),
  goneSchedule: withNoTools("billy"),
} as const satisfies Record<string, RunFacts>;

export type RunKind = keyof typeof runFacts;
