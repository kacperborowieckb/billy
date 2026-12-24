import { mostAlbumPictures } from "../channels/channel.ts";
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

const placedPicturesOf = ({ result }: Pick<FinishedJob, "result">) =>
  typeof result === "string"
    ? []
    : result.flatMap((item) => {
        if ("text" in item) {
          return [];
        }
        return "album" in item ? item.album : [item];
      });

export const unsentPictureItemsOf = (
  taken: readonly TakenPicture[]
): readonly JobMessageItem[] =>
  taken
    .filter(({ isSent }) => !isSent)
    .map(({ fileId, caption }) => ({ pictures: [{ fileId, caption }] }));

export const pageItemsOf = (
  pageIds: readonly string[]
): readonly JobMessageItem[] => pageIds.map((page) => ({ page }));

export const itemsOfFinishedJob = (
  finished: FinishedJob,
  taken: readonly TakenPicture[],
  textAfter: string | undefined
): readonly JobMessageItem[] => {
  const { result, leaveOutPictures = false } = finished;
  const written =
    typeof result === "string"
      ? [{ text: joined([result, textAfter]) }]
      : [
          ...result,
          ...(textAfter === undefined ? [] : [{ text: textAfter }]),
        ].flatMap((item): readonly JobMessageItem[] => {
          if ("text" in item) {
            return [{ text: item.text }];
          }
          return placedItemsOf("album" in item ? item.album : [item], taken);
        });
  const billyChose = leaveOutPictures || placedPicturesOf(finished).length > 0;
  return [...written, ...(billyChose ? [] : unsentPictureItemsOf(taken))];
};

export const writtenTextOf = (
  { result }: Pick<FinishedJob, "result">,
  taken: readonly TakenPicture[],
  textAfter: string | undefined
) =>
  joined([
    ...(typeof result === "string"
      ? [result]
      : result.map((item) =>
          "text" in item
            ? item.text
            : messagePicturesOf("album" in item ? item.album : [item], taken)
                .map(({ caption }) => `[Picture: ${caption}]`)
                .join("\n")
        )),
    textAfter,
  ]);

export const refusalOfPlaced = (
  placed: readonly PlacedPicture[],
  taken: readonly TakenPicture[]
) => {
  const numbers = placed.map(({ picture }) => picture);
  const unknown = numbers.filter((number) =>
    taken.every(({ pictureNumber }) => pictureNumber !== number)
  );
  if (unknown.length > 0) {
    return `This job took no picture with the number ${unknown.join(", ")}. ${
      taken.length === 0
        ? "It took no picture."
        : `Its pictures are ${taken.map(({ pictureNumber }) => pictureNumber).join(", ")}.`
    }`;
  }
  return new Set(numbers).size === numbers.length
    ? undefined
    : "Place each picture only one time.";
};

export const refusalOfFinished = (
  finished: FinishedJob,
  taken: readonly TakenPicture[]
) => refusalOfPlaced(placedPicturesOf(finished), taken);
