import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout } from "node:timers/promises";

import {
  watchLiveViewPath,
  WatchLiveViewAnswerSchema,
  watchPassScheme,
} from "@repo/contracts/live-view";
import type { LiveView } from "@repo/contracts/live-view";
import { Schema } from "effect";

export interface SeenPicture {
  readonly takenAtMillis: number;
  readonly arrivedAtMillis: number;
  readonly answerBytes: number;
}

export interface SeenLine {
  readonly atMillis: number;
  readonly text: string;
}

export interface WatchRecord {
  readonly openedAtMillis: number;
  readonly endedAtMillis: number;
  readonly pictures: readonly SeenPicture[];
  readonly lines: readonly SeenLine[];
  readonly answers: number;
  readonly answerBytes: number;
  readonly answersWithNoPicture: number;
  readonly refusedStatus?: number;
}

export interface WatchRequest {
  readonly workerUrl: string;
  readonly authorization: string;
  readonly jobId: string;
  readonly isOver: () => boolean;
  readonly picturesTo?: string | undefined;
  readonly onLine?: (line: SeenLine) => void;
}

const restMillis = 500;

const rest = () => setTimeout(restMillis);

const lineOf = (view: LiveView) =>
  view._tag === "Live"
    ? `${view._tag}: ${view.line}`
    : `${view._tag}: ${view.text}`;

const savePicture = async (
  directory: string,
  { arrivedAtMillis }: SeenPicture,
  jpegBase64: string
) => {
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, `${arrivedAtMillis}.jpg`),
    Buffer.from(jpegBase64, "base64")
  );
};

const decodeAnswer = Schema.decodeUnknownSync(
  Schema.fromJsonString(WatchLiveViewAnswerSchema)
);

export const watchLiveView = async ({
  workerUrl,
  authorization,
  jobId,
  isOver,
  picturesTo,
  onLine,
}: WatchRequest): Promise<WatchRecord> => {
  const openedAtMillis = Date.now();
  const pictures: SeenPicture[] = [];
  const lines: SeenLine[] = [];
  let proof = authorization;
  let seenPictureId: string | undefined;
  let answers = 0;
  let answerBytes = 0;
  let answersWithNoPicture = 0;
  const record = (refusedStatus?: number): WatchRecord => ({
    openedAtMillis,
    endedAtMillis: Date.now(),
    pictures,
    lines,
    answers,
    answerBytes,
    answersWithNoPicture,
    ...(refusedStatus === undefined ? {} : { refusedStatus }),
  });
  while (!isOver()) {
    // oxlint-disable-next-line no-await-in-loop
    const response = await fetch(new URL(watchLiveViewPath, workerUrl), {
      method: "POST",
      headers: { authorization: proof, "content-type": "application/json" },
      body: JSON.stringify({ jobId, seenPictureId }),
    });
    // oxlint-disable-next-line no-await-in-loop
    const text = await response.text();
    const arrivedAtMillis = Date.now();
    if (!response.ok) {
      return record(response.status);
    }
    const { view, watchPass } = decodeAnswer(text);
    answers += 1;
    answerBytes += text.length;
    proof = watchPass === undefined ? proof : `${watchPassScheme}${watchPass}`;
    const line = { atMillis: arrivedAtMillis, text: lineOf(view) };
    if (line.text !== lines.at(-1)?.text) {
      lines.push(line);
      onLine?.(line);
    }
    if (view._tag === "Ended") {
      break;
    }
    const picture = view._tag === "Live" ? view.picture : undefined;
    if (picture === undefined) {
      answersWithNoPicture += view._tag === "Live" ? 1 : 0;
      // oxlint-disable-next-line no-await-in-loop
      await rest();
    } else {
      seenPictureId = picture.pictureId;
      if (picture.jpegBase64 !== undefined) {
        const seen = {
          takenAtMillis: picture.takenAtMillis,
          arrivedAtMillis,
          answerBytes: text.length,
        };
        pictures.push(seen);
        if (picturesTo !== undefined) {
          // oxlint-disable-next-line no-await-in-loop
          await savePicture(picturesTo, seen, picture.jpegBase64);
        }
      }
    }
  }
  return record();
};

const middleOf = (values: readonly number[]) =>
  values.toSorted((left, right) => left - right)[
    Math.floor(values.length / 2)
  ] ?? 0;

const secondsOf = (millis: number) => (millis / 1000).toFixed(1);

const kilobytesOf = (bytes: number) => Math.round(bytes / 1000);

export const watchSummaryOf = ({
  openedAtMillis,
  endedAtMillis,
  pictures,
  answers,
  answerBytes,
  answersWithNoPicture,
  refusedStatus,
}: WatchRecord) => {
  const delays = pictures.map(
    ({ takenAtMillis, arrivedAtMillis }) => arrivedAtMillis - takenAtMillis
  );
  const [first] = pictures;
  const liveMillis =
    first === undefined ? 0 : endedAtMillis - first.arrivedAtMillis;
  return [
    ...(refusedStatus === undefined
      ? []
      : [`Refused with status ${refusedStatus}`]),
    `First picture: ${first === undefined ? "none" : `${secondsOf(first.arrivedAtMillis - openedAtMillis)} s after the view opened`}`,
    `Pictures: ${pictures.length} in ${secondsOf(liveMillis)} s; answers: ${answers}; live answers with no picture: ${answersWithNoPicture}`,
    `Delay from taken to arrived: middle ${middleOf(delays)} ms, longest ${Math.max(0, ...delays)} ms`,
    `Data: ${kilobytesOf(answerBytes)} kB, ${liveMillis === 0 ? 0 : kilobytesOf((answerBytes * 60_000) / liveMillis)} kB a minute`,
  ];
};
