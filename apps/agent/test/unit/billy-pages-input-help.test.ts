import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import {
  exampleMakeCall,
  helpWithPagesInput,
} from "../../src/billy-page/billy-pages-input-help.ts";
import { ChatPagesInput } from "../../src/billy-page/billy-pages-input.ts";
import { boundedPartOf } from "../../src/bounded-value.ts";
import {
  effectInputSchema,
  inputValidationOf,
} from "../../src/model-gateway/input-validation.ts";
import { invalidInputTextOf } from "../../src/model-gateway/invalid-input-text.ts";

const pagesTool = {
  deferred: true,
  helpWithInvalidInput: helpWithPagesInput,
} as unknown as Parameters<typeof invalidInputTextOf>[0];

describe("the stored form of an old make call", () => {
  it("keeps no part of the sources, so the next call has no half call to copy", () => {
    const { kept, complete } = boundedPartOf(
      Schema.toJsonSchemaDocument(ChatPagesInput).schema,
      {
        ...exampleMakeCall,
        servicesLeftOut: [
          { connection: "notion", because: "owner_left_it_out" },
        ],
      }
    );

    expect({ kept, complete }).toEqual({
      kept: { op: "make" },
      complete: false,
    });
  });
});

describe("the answer to an invalid input of billy_pages", () => {
  it("has an example that the tool accepts", () => {
    expect(Schema.decodeUnknownSync(ChatPagesInput)(exampleMakeCall)).toEqual(
      exampleMakeCall
    );
  });

  it("names each wrong and each missing field at one time, with the load and the example", async () => {
    const input = {
      op: "make",
      name: 7,
      sources: [{ kind: "query" }, { kind: "script" }],
    };
    const validation = await inputValidationOf(
      effectInputSchema(ChatPagesInput)
    )(input);
    if (validation.success) {
      throw new Error("The input is valid");
    }

    const text = invalidInputTextOf(
      pagesTool,
      { toolName: "billy_pages", input },
      validation.error
    );

    expect(text).toContain('["name"]');
    expect(text).toContain('["sources"][0]["routineId"]');
    expect(text).toContain('["sources"][1]["script"]');
    expect(text).toContain("also needs: request, locale, layout");
    expect(text).toContain("load it with load_tools");
    expect(text).toContain(JSON.stringify(exampleMakeCall));
  });

  it("says nothing about missing fields for another op", () => {
    expect(helpWithPagesInput({ op: "read" })).not.toContain("also needs");
  });
});
