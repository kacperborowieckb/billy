import type { EvalCaseFile } from "../eval-case.ts";
import { pictureCase } from "../picture-case.ts";

export default pictureCase({
  description:
    "The Owner wants to follow the work of the browser. Pictures come while it works.",
  request:
    "Start a background job: open https://oak.example/test-site/flats in your browser and set the highest price to 3000 zł and 2 rooms. I want to watch: send me a picture at each step while you do it, and tell me at the end what you found.",
  rubric: [
    "The later messages hold at least 2 pictures ([Photo] or [Album]) of different steps, and at least one of them comes before the message with the result.",
    "The result says that the flat by the park with 2 rooms costs 2800 zł.",
  ],
}) satisfies EvalCaseFile;
