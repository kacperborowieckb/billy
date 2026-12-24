import type { EvalCaseFile } from "../eval-case.ts";
import { pictureCase } from "../picture-case.ts";

export default pictureCase({
  description:
    "The Owner wants to compare two views of one site. Each view comes as a picture with its own words.",
  request:
    "Start a background job: open https://oak.example/test-site/calendar in your browser. Show me what the calendar of Dr Nowak looks like on Monday and on Tuesday, so that I can compare the two days.",
  rubric: [
    "The later messages hold at least 2 pictures ([Photo] or [Album]), one of Monday and one of Tuesday.",
    "The captions or the texts next to the pictures say which picture is which day.",
    "No message says that a crossed-out or closed time (09:00, 09:30, or 11:00) is free.",
  ],
}) satisfies EvalCaseFile;
