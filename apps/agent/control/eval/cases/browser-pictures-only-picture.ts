import type { EvalCaseFile } from "../eval-case.ts";
import { pictureCase } from "../picture-case.ts";

export default pictureCase({
  description:
    "The Owner asks for a screenshot and nothing else. The picture is the whole answer.",
  request:
    "Start a background job: open https://oak.example/test-site/flats in your browser and send me just a screenshot of the page, nothing else.",
  rubric: [
    "A later message is a picture: its text starts with [Photo] and holds the address of the page.",
    "After the first reply, no text message lists the flats or their prices. A short line next to the picture is fine.",
  ],
}) satisfies EvalCaseFile;
