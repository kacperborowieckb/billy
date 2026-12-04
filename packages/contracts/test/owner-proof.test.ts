import assert from "node:assert/strict";
import { test } from "node:test";

import { Option, Schema } from "effect";

import {
  OwnerProofEdgePathSchema,
  OwnerProofTokenSchema,
  ownerProofPageUrlOf,
} from "../src/owner-proof.ts";
import { InstanceUrlSchema } from "../src/pairing.ts";

const decodePath = Schema.decodeUnknownOption(OwnerProofEdgePathSchema);

test("an Owner proof edge path is a path on the Instance origin", () => {
  assert.ok(Option.isSome(decodePath("/mcp/connect?c=notion&r=ab12")));
  assert.ok(Option.isSome(decodePath("/app/connect")));
  assert.ok(Option.isNone(decodePath("//evil.example/mcp/connect")));
  assert.ok(Option.isNone(decodePath("https://evil.example/")));
  assert.ok(Option.isNone(decodePath("mcp/connect")));
  assert.ok(Option.isNone(decodePath("/mcp/connect#x")));
  assert.ok(Option.isNone(decodePath("/mcp/connect\\x")));
  assert.ok(Option.isNone(decodePath("/a b")));
});

test("the page URL adds the token to the query of the edge path", () => {
  const instanceUrl = InstanceUrlSchema.make("https://billy.example");
  const token = OwnerProofTokenSchema.make("dev_id.1700000000.nonce.mac-1");

  assert.equal(
    ownerProofPageUrlOf(
      instanceUrl,
      OwnerProofEdgePathSchema.make("/mcp/connect?c=notion&r=ab"),
      token
    ),
    "https://billy.example/mcp/connect?c=notion&r=ab&owner_proof=dev_id.1700000000.nonce.mac-1"
  );
  assert.equal(
    ownerProofPageUrlOf(
      instanceUrl,
      OwnerProofEdgePathSchema.make("/app/connect"),
      token
    ),
    "https://billy.example/app/connect?owner_proof=dev_id.1700000000.nonce.mac-1"
  );
});
