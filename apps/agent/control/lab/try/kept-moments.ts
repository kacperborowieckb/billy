import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import nodePath from "node:path";

import { DateTime, Option, Schema } from "effect";

import { KeptMomentSchema } from "../../../src/lab/try-schema.ts";
import type {
  KeptMoment,
  KeptMoments,
  ListedMoment,
  MomentToKeep,
} from "../../../src/lab/try-schema.ts";

const KeptMomentJsonSchema = Schema.fromJsonString(KeptMomentSchema);

const fileEnding = ".json";

const isId = Schema.is(Schema.String.pipe(Schema.check(Schema.isUUID())));

export const defaultMomentsFolder = () =>
  nodePath.join(
    process.env["XDG_DATA_HOME"] ?? nodePath.join(homedir(), ".local", "share"),
    "billy-lab",
    "moments"
  );

const makePrivateFolder = (folder: string) => {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(nodePath.join(folder, ".gitignore"), "*\n");
};

export const keptMomentsIn = (folder: string) => {
  const fileOf = (id: string) => nodePath.join(folder, `${id}${fileEnding}`);

  const read = (id: string): Option.Option<KeptMoment> =>
    isId(id) && existsSync(fileOf(id))
      ? Schema.decodeUnknownOption(KeptMomentJsonSchema)(
          readFileSync(fileOf(id), "utf-8")
        )
      : Option.none();

  const listed = (): readonly ListedMoment[] =>
    (existsSync(folder) ? readdirSync(folder) : [])
      .filter((file) => file.endsWith(fileEnding))
      .map((file) => file.slice(0, -fileEnding.length))
      .filter((id) => isId(id))
      .map((id) => ({
        id,
        kept: read(id).pipe(
          Option.map(({ name, note, kind, keptAt }) => ({
            name,
            note,
            kind,
            keptAt,
          })),
          Option.getOrNull
        ),
      }))
      .toSorted((left, right) =>
        (right.kept?.keptAt ?? "").localeCompare(left.kept?.keptAt ?? "")
      );

  const keep = (moment: MomentToKeep) => {
    makePrivateFolder(folder);
    const id = randomUUID();
    writeFileSync(
      fileOf(id),
      Schema.encodeSync(KeptMomentJsonSchema)({
        ...moment,
        keptAt: DateTime.formatIso(DateTime.nowUnsafe()),
      }),
      { mode: 0o600 }
    );
    return id;
  };

  const remove = (id: string) => {
    if (!isId(id) || !existsSync(fileOf(id))) {
      return false;
    }
    rmSync(fileOf(id));
    return true;
  };

  const list = (): KeptMoments => ({ folder, moments: listed() });

  return { read, list, keep, remove };
};
