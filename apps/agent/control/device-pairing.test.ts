import { InstanceUrlSchema, PairingCodeSchema } from "@repo/contracts/pairing";
import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";

import { instanceUrlOf, renderPairingCode } from "./device-pairing.ts";

describe("the pairing code output of the Operator CLI", () => {
  it("holds the pairing link, the code, the expiry, and a QR code of the link", () => {
    const output = renderPairingCode(
      InstanceUrlSchema.make("https://billy.example.com"),
      {
        code: PairingCodeSchema.make("0123456789abcdefghjk"),
        expiresAt: "2026-12-04T18:10:00.000Z",
      }
    );

    expect(output).toContain(
      "Link: billy://pair?instance=https%3A%2F%2Fbilly.example.com&code=0123456789abcdefghjk"
    );
    expect(output).toContain("Code: 0123456789abcdefghjk");
    expect(output).toContain("Valid until: 2026-12-04T18:10:00.000Z");
    expect(output).toMatch(/[▀▄█]/u);
  });

  it("takes an origin as the Instance URL and refuses a URL with a path", async () => {
    expect(
      await Effect.runPromise(instanceUrlOf("http://192.168.1.20:8787/"))
    ).toBe("http://192.168.1.20:8787");
    expect(
      Exit.isFailure(
        await Effect.runPromiseExit(
          instanceUrlOf("https://billy.example.com/app")
        )
      )
    ).toBe(true);
  });
});
