import { DateTime } from "effect";

import type { CodeOfferChoice } from "../approval/code-offer.ts";
import type { ContactDetail } from "../contact-details/contact-details.ts";
import type { PreparedForm } from "../prepared-form/prepared-form.ts";
import { formCardOf, longestCard, whyNoCardFor } from "./form-card.ts";

export interface FormsToOffer {
  readonly formNumber: number;
  readonly forms: readonly PreparedForm[];
  readonly details: readonly ContactDetail[];
  readonly until: DateTime.Utc;
  readonly earlierSends: readonly string[];
}

export interface FormOffer {
  readonly cardText: string;
  readonly choices: readonly CodeOfferChoice[];
}

export const tooLongReason = "the card is too long for one message";

export const noCardReasonOf = (forms: readonly PreparedForm[]) =>
  forms.map(whyNoCardFor).find((reason) => reason !== undefined);

const detailsOf = (form: PreparedForm, details: readonly ContactDetail[]) =>
  details.filter(({ name }) => form.details.includes(name));

const summaryOf = (host: string, label: string, isOnlyOne: boolean) =>
  isOnlyOne
    ? `Send the form at ${host}`
    : `Send the form at ${host} (${label})`;

export const formOfferOf = ({
  formNumber,
  forms,
  details,
  until,
  earlierSends,
}: FormsToOffer): FormOffer | undefined => {
  const card = formCardOf(forms, details);
  if (card === undefined) {
    return undefined;
  }
  const cardText = [...earlierSends, card.text].join("\n\n");
  return cardText.length > longestCard
    ? undefined
    : {
        cardText,
        choices: forms.map((form, option) => {
          const name = card.labels[option] ?? `Option ${option + 1}`;
          return {
            name,
            calls: [
              {
                input: {
                  form: formNumber,
                  option,
                  details: detailsOf(form, details).map(
                    ({ detailId }) => detailId
                  ),
                  until: DateTime.formatIso(until),
                },
                summary: summaryOf(form.host, name, forms.length === 1),
              },
            ],
          };
        }),
      };
};
