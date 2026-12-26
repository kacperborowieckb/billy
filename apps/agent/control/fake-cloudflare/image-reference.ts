import type { FakeImage } from "./account-contents.ts";
import { fakeId } from "./fake-ids.ts";

export const referenceOf = ({ repository, tag }: FakeImage) =>
  `${repository}/${tag}`;

export const digestOf = (image: FakeImage) =>
  `sha256:${fakeId(referenceOf(image)).repeat(2)}`;
