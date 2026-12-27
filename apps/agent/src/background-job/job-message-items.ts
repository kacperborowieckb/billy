import { mostAlbumPictures } from "../channels/channel.ts";
import { isSettledForm, isToldForm } from "../form-send/form-lines.ts";
import { formMessageOf } from "../prepared-form/form-message.ts";
import type { JobForm } from "./job-forms.ts";
import type { FinishedJob, PlacedPicture } from "./job-turn-tools.ts";
import type { TakenPicture } from "./taken-pictures.ts";

export interface MessagePicture {
  readonly fileId: string;
  readonly caption: string;
}

export type JobMessageItem =
  | { readonly text: string }
  | {
      readonly pictures: readonly [MessagePicture, ...MessagePicture[]];
    }
  | { readonly page: string };

export const isTextItem = (
  item: JobMessageItem
): item is Extract<JobMessageItem, { readonly text: string }> => "text" in item;

const joined = (texts: readonly (string | undefined)[]) =>
  texts.filter((text) => text !== undefined).join("\n\n");

const captionOf = ({ caption, url }: TakenPicture, comment = "") =>
  comment.trim() === "" ? caption : `${comment.trim()}\n${url}`;

const messagePicturesOf = (
  placed: readonly PlacedPicture[],
  taken: readonly TakenPicture[]
) =>
  placed.flatMap(({ picture, comment }) => {
    const found = taken.find(({ pictureNumber }) => pictureNumber === picture);
    return found === undefined
      ? []
      : [{ fileId: found.fileId, caption: captionOf(found, comment) }];
  });

export const albumItemsOf = (
  pictures: readonly MessagePicture[]
): readonly JobMessageItem[] => {
  const [first, ...others] = pictures;
  if (first === undefined) {
    return [];
  }
  if (pictures.length <= mostAlbumPictures) {
    return [{ pictures: [first, ...others] }];
  }
  const size =
    pictures.length === mostAlbumPictures + 1
      ? mostAlbumPictures - 1
      : mostAlbumPictures;
  return [
    { pictures: [first, ...pictures.slice(1, size)] },
    ...albumItemsOf(pictures.slice(size)),
  ];
};

export const placedItemsOf = (
  placed: readonly PlacedPicture[],
  taken: readonly TakenPicture[]
) => albumItemsOf(messagePicturesOf(placed, taken));

export interface MadeForOwner {
  readonly pictures: readonly TakenPicture[];
  readonly forms: readonly JobForm[];
}

type ResultItem = Exclude<FinishedJob["result"], string>[number];

const resultItemsOf = ({
  result,
}: Pick<FinishedJob, "result">): readonly ResultItem[] =>
  typeof result === "string" ? [{ text: result }] : result;

const placedPicturesOf = (finished: Pick<FinishedJob, "result">) =>
  resultItemsOf(finished).flatMap((item) => {
    if ("text" in item || "form" in item) {
      return [];
    }
    return "album" in item ? item.album : [item];
  });

const placedFormsOf = (finished: Pick<FinishedJob, "result">) =>
  resultItemsOf(finished).flatMap((item) =>
    "form" in item ? [item.form] : []
  );

const formTextsOf = (forms: readonly JobForm[]) =>
  forms
    .filter((form) => !isSettledForm(form))
    .map(({ report }) => formMessageOf(report));

export const untoldFormTextsOf = (forms: readonly JobForm[]) =>
  forms.some(isToldForm) ? [] : formTextsOf(forms);

const formTextOf = (placed: number, forms: readonly JobForm[]) =>
  formTextsOf(forms.filter(({ formNumber }) => formNumber === placed));

const unplacedFormTextsOf = (
  finished: Pick<FinishedJob, "result">,
  forms: readonly JobForm[]
) => (placedFormsOf(finished).length > 0 ? [] : untoldFormTextsOf(forms));

export const unsentPictureItemsOf = (
  taken: readonly TakenPicture[]
): readonly JobMessageItem[] =>
  taken
    .filter(({ isSent }) => !isSent)
    .map(({ fileId, caption }) => ({ pictures: [{ fileId, caption }] }));

export const pageItemsOf = (
  pageIds: readonly string[]
): readonly JobMessageItem[] => pageIds.map((page) => ({ page }));

const writtenItemsOf = (
  { result }: Pick<FinishedJob, "result">,
  textAfter: string | undefined
): readonly ResultItem[] =>
  typeof result === "string"
    ? [{ text: joined([result, textAfter]) }]
    : [...result, ...(textAfter === undefined ? [] : [{ text: textAfter }])];

export const itemsOfFinishedJob = (
  finished: FinishedJob,
  { pictures, forms }: MadeForOwner,
  textAfter: string | undefined
): readonly JobMessageItem[] => {
  const written = writtenItemsOf(finished, textAfter).flatMap(
    (item): readonly JobMessageItem[] => {
      if ("text" in item) {
        return [{ text: item.text }];
      }
      if ("form" in item) {
        return formTextOf(item.form, forms).map((text) => ({ text }));
      }
      return placedItemsOf("album" in item ? item.album : [item], pictures);
    }
  );
  const billyChose =
    finished.leaveOutPictures === true || placedPicturesOf(finished).length > 0;
  return [
    ...written,
    ...unplacedFormTextsOf(finished, forms).map((text) => ({ text })),
    ...(billyChose ? [] : unsentPictureItemsOf(pictures)),
  ];
};

export const writtenTextOf = (
  finished: Pick<FinishedJob, "result">,
  { pictures, forms }: MadeForOwner,
  textAfter: string | undefined
) =>
  joined([
    ...writtenItemsOf(finished, textAfter).flatMap((item) => {
      if ("text" in item) {
        return [item.text];
      }
      if ("form" in item) {
        return formTextOf(item.form, forms);
      }
      return [
        messagePicturesOf("album" in item ? item.album : [item], pictures)
          .map(({ caption }) => `[Picture: ${caption}]`)
          .join("\n"),
      ];
    }),
    ...unplacedFormTextsOf(finished, forms),
  ]);

const refusalOfNumbers = (
  what: "form" | "picture",
  placed: readonly number[],
  made: readonly number[]
) => {
  const unknown = placed.filter((number) => !made.includes(number));
  if (unknown.length > 0) {
    return `This job has no ${what} with the number ${unknown.join(", ")}. ${
      made.length === 0
        ? `It has no ${what}.`
        : `Its ${what}s are ${made.join(", ")}.`
    }`;
  }
  return new Set(placed).size === placed.length
    ? undefined
    : `Place each ${what} only one time.`;
};

export const refusalOfPlaced = (
  placed: readonly PlacedPicture[],
  taken: readonly TakenPicture[]
) =>
  refusalOfNumbers(
    "picture",
    placed.map(({ picture }) => picture),
    taken.map(({ pictureNumber }) => pictureNumber)
  );

export const refusalOfFinished = (
  finished: FinishedJob,
  { pictures, forms }: MadeForOwner
) =>
  refusalOfPlaced(placedPicturesOf(finished), pictures) ??
  refusalOfNumbers(
    "form",
    placedFormsOf(finished),
    forms.map(({ formNumber }) => formNumber)
  );
