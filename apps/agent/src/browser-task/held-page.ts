import { Schema } from "effect";

import type { BrowserVisitor } from "../browser/browser-engine.ts";
import type { BrowserLook } from "../browser/browser-look.ts";
import type { OpenPage } from "../browser/open-page.ts";
import type { TextMask } from "../contact-details/contact-detail-mask.ts";
import { PreparedFormSchema } from "../prepared-form/prepared-form.ts";
import type { PreparedForm } from "../prepared-form/prepared-form.ts";
import type { SavedElement, SavedStep } from "../prepared-form/saved-path.ts";
import type { StoppedSend } from "./stopped-send.ts";

export interface FormOnPage {
  readonly _tag: "PreparedForm";
  readonly form: PreparedForm;
  readonly pathOnAddress: readonly SavedStep[];
  readonly stoppedSend: StoppedSend | undefined;
}

export interface CodeOnPage {
  readonly _tag: "CodePage";
  readonly formNumber: number;
  readonly form: PreparedForm;
  readonly before: BrowserLook;
  readonly field: SavedElement;
  readonly submit: SavedElement;
  readonly values: readonly string[];
  readonly mask: TextMask;
}

export interface HeldPage {
  readonly jobId: string;
  readonly page: OpenPage;
  readonly shows: FormOnPage | CodeOnPage;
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
    shows._tag === "PreparedForm" &&
    heldFor === jobId &&
    page.visitor.locale === visitor.locale &&
    page.visitor.timeZone === visitor.timeZone &&
    forms.some((form) => isSameForm(form, shows.form));

export const showsCodeOf =
  ({
    jobId,
    formNumber,
  }: {
    readonly jobId: string;
    readonly formNumber: number;
  }): IsWantedPage =>
  ({ jobId: heldFor, shows }) =>
    shows._tag === "CodePage" &&
    heldFor === jobId &&
    shows.formNumber === formNumber;
