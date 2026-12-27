import { Schema } from "effect";

import type { BrowserVisitor } from "../browser/browser-engine.ts";
import type { OpenPage } from "../browser/open-page.ts";
import { PreparedFormSchema } from "../prepared-form/prepared-form.ts";
import type { PreparedForm } from "../prepared-form/prepared-form.ts";
import type { SavedStep } from "../prepared-form/saved-path.ts";
import type { StoppedSend } from "./stopped-send.ts";

export interface FormOnPage {
  readonly _tag: "PreparedForm";
  readonly form: PreparedForm;
  readonly pathOnAddress: readonly SavedStep[];
  readonly stoppedSend: StoppedSend | undefined;
}

export interface HeldPage {
  readonly jobId: string;
  readonly page: OpenPage;
  readonly shows: FormOnPage;
}

export type IsWantedPage = (held: HeldPage) => boolean;

export const noHeldPage: IsWantedPage = () => false;

interface WantedForm {
  readonly jobId: string;
  readonly forms: readonly PreparedForm[];
  readonly visitor: BrowserVisitor;
}

const isSameForm = Schema.toEquivalence(PreparedFormSchema);

export const showsFormOf =
  ({ jobId, forms, visitor }: WantedForm): IsWantedPage =>
  ({ jobId: heldFor, page, shows }) =>
    heldFor === jobId &&
    page.visitor.locale === visitor.locale &&
    page.visitor.timeZone === visitor.timeZone &&
    forms.some((form) => isSameForm(form, shows.form));
