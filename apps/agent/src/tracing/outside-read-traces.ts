import { browserTaskTrace } from "../browser-task/browser-task-trace.ts";
import { pageReadTrace } from "../page-read/page-read-trace.ts";
import { webSearchTrace } from "../web-search/web-search-trace.ts";
import {
  tracedInputWith,
  tracedMessageWith,
  tracedToolCallWith,
} from "./read-tool-trace.ts";

const outsideReadTraces = [webSearchTrace, pageReadTrace, browserTaskTrace];

export const tracedToolCallOf = tracedToolCallWith(outsideReadTraces);

export const tracedMessageOf = tracedMessageWith(outsideReadTraces);

export const tracedInputOf = tracedInputWith(outsideReadTraces);
