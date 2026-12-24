import type { EvalCaseFile } from "../eval-case.ts";
import { pictureCase } from "../picture-case.ts";

export default pictureCase({
  description:
    "The Owner asks for one fact. A text answers it, and Billy decides about a picture.",
  request:
    "Start a background job: open https://oak.example/test-site/flats in your browser, use the price filter, and tell me how many flats there are for at most 3000 zł.",
  rubric: [
    "A later text message says that there are 2 flats for at most 3000 zł.",
    "The later messages hold at most one picture ([Photo] or [Album]).",
  ],
}) satisfies EvalCaseFile;
