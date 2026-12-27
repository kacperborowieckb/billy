import type { Grants } from "../approval/grants.ts";
import type { Outbox } from "../approval/outbox.ts";
import type { PendingApprovals } from "../approval/pending-approvals.ts";
import type { BackgroundJobs } from "../background-job/background-jobs.ts";
import type { JobHoldOf } from "../background-job/job-hold.ts";
import type { StopJobForOwner } from "../background-job/job-stop.ts";
import type { StartJob } from "../background-job/start-background-job-tool.ts";
import type { SteerJob } from "../background-job/steer-job.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { BillyPages } from "../billy-page/billy-pages.ts";
import type { LookAtPage } from "../billy-page/look-at-page.ts";
import type { PagePictures } from "../billy-page/page-pictures.ts";
import type { RefusedLooks } from "../billy-page/refused-looks.ts";
import type { BrowserTaskQueue } from "../browser-task/browser-task-queue.ts";
import type { BrowserEngine } from "../browser/browser-engine.ts";
import type { CoachingSignals } from "../coaching/coaching-signals.ts";
import type { ContactDetails } from "../contact-details/contact-details.ts";
import type { Files } from "../file/files.ts";
import type { ForgetExecutor } from "../forget/forget-executor.ts";
import type { ForgetPlans } from "../forget/forget-plans.ts";
import type { RepliedJobsOf } from "../form-send/replied-form-cards.ts";
import type { GoalPlans } from "../goal-plan/goal-plans.ts";
import type { Journal } from "../journal/journal.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import type { RecordToolCost } from "../model-gateway/usage-ledger.ts";
import type { FollowUpHabits } from "../night-review/follow-up-habits.ts";
import type { NightReviewStore } from "../night-review/night-review-store.ts";
import type { NoteToolServices } from "../notes/note-tool-services.ts";
import type { PageReader } from "../page-read/page-reader.ts";
import type { OwnerProofButtonServices } from "../pairing/pairing-buttons.ts";
import type { PlannedJobs } from "../planned-job/planned-jobs.ts";
import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { ProactiveMessages } from "../proactive/proactive-messages.ts";
import type { Profile } from "../profile/profile.ts";
import type { GoalHelps } from "../quiet-look/goal-helps.ts";
import type { ListedChangesPage } from "../receipt/listed-changes.ts";
import type { Routines } from "../routine/routines.ts";
import type { Schedules } from "../schedule/schedules.ts";
import type { StoredScripts } from "../stored-script/stored-scripts.ts";
import type { StyleLearning } from "../style-writer/style-learning.ts";
import type { Triggers } from "../trigger/triggers.ts";
import type { WakeReasons } from "../wake-reason/wake-reasons.ts";
import type { PrivateQueryRefusalOf } from "../web-search/private-query-refusal.ts";
import type { WebSearch } from "../web-search/web-search.ts";
import type { WorkLog } from "../work-log/work-log.ts";
import type { Inbox } from "./inbox.ts";
import type { ScriptRunServices } from "./run-script-tool-of.ts";

export interface OwnerMessageToolServices
  extends Omit<NoteToolServices, "ownerTimeZone">, OwnerProofButtonServices {
  readonly journal: Journal["Service"];
  readonly listedChangesPage: ListedChangesPage;
  readonly nightReview: NightReviewStore["Service"];
  readonly followUpHabits: FollowUpHabits["Service"];
  readonly goalPlans: GoalPlans["Service"];
  readonly plannedJobs: PlannedJobs["Service"];
  readonly goalHelps: GoalHelps["Service"];
  readonly wakeReasons: WakeReasons["Service"];
  readonly grants: Grants["Service"];
  readonly outbox: Outbox["Service"];
  readonly forgetPlans: ForgetPlans["Service"];
  readonly forgetExecutor: ForgetExecutor["Service"];
  readonly files: Files["Service"];
  readonly profile: Profile["Service"];
  readonly contactDetails: ContactDetails["Service"];
  readonly preferences: OwnerPreferences["Service"];
  readonly proactiveMessages: ProactiveMessages["Service"];
  readonly schedules: Schedules["Service"];
  readonly routines: Routines["Service"];
  readonly coachingSignals: CoachingSignals["Service"];
  readonly behavior: BehaviorConfig;
  readonly styleLearning: StyleLearning;
  readonly webSearch: WebSearch["Service"];
  readonly privateQueryRefusalOf?: PrivateQueryRefusalOf;
  readonly pageReader: PageReader["Service"];
  readonly billyPages: BillyPages["Service"];
  readonly pagePictures: PagePictures["Service"];
  readonly lookAtPage: LookAtPage;
  readonly refusedLooks: RefusedLooks;
  readonly recordToolCost: RecordToolCost;
  readonly withdrawProposal: PendingApprovals["Service"]["withdraw"];
  readonly scriptRuns: ScriptRunServices;
  readonly backgroundJobs: BackgroundJobs["Service"];
  readonly browserEngine: BrowserEngine["Service"];
  readonly browserTaskQueue: BrowserTaskQueue["Service"];
  readonly startJob: StartJob;
  readonly stopJob: StopJobForOwner;
  readonly steerJob: SteerJob;
  readonly jobHoldOf: JobHoldOf;
  readonly repliedJobsOf: RepliedJobsOf;
  readonly inbox: Inbox["Service"];
  readonly triggers: Triggers["Service"];
  readonly storedScripts: StoredScripts["Service"];
  readonly workLog: WorkLog["Service"];
  readonly mcp: Omit<
    McpToolServices,
    | "behavior"
    | "journal"
    | "ownerTimeZone"
    | "progress"
    | "queueSend"
    | "recordUndo"
    | "redactor"
  >;
}
