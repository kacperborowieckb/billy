import { InstanceUrlSchema, PairingCodeSchema } from "@repo/contracts/pairing";
import { Effect, Exit } from "effect";
import { encode } from "uqr";
import { describe, expect, it } from "vitest";

import { instanceUrlOf, renderPairingCode } from "./device-pairing.ts";

const qrQuietZoneModules = 4;

const lightBackground = "47";

// oxlint-disable-next-line no-control-regex
const qrModulePattern = /\u001B\[(?<background>4[07])m/gu;

const qrRowsOf = (output: string) =>
  output
    .split("\n")
    .map((line) =>
      [...line.matchAll(qrModulePattern)].map(({ groups }) =>
        groups?.background === lightBackground ? "light" : "dark"
      )
    )
    .filter((row) => row.length > 0);

const lightBorder = Array.from({ length: qrQuietZoneModules }, () => "light");

const link =
  "billy://pair?instance=https%3A%2F%2Fbilly.example.com&code=0123456789abcdefghjk";

describe("the pairing code output of the Operator CLI", () => {
  it("holds the pairing link, the code, the expiry, and a QR code of the link", () => {
    const output = renderPairingCode(
      InstanceUrlSchema.make("https://billy.example.com"),
      {
        code: PairingCodeSchema.make("0123456789abcdefghjk"),
        expiresAt: "2026-12-04T18:10:00.000Z",
      }
    );

    expect(output).toContain(`Link: ${link}`);
    expect(output).toContain("Code: 0123456789abcdefghjk");
    expect(output).toContain("Valid until: 2026-12-04T18:10:00.000Z");
    const rows = qrRowsOf(output);
    expect(rows.length).toBeGreaterThan(2 * qrQuietZoneModules);
    for (const row of [
      ...rows.slice(0, qrQuietZoneModules),
      ...rows.slice(-qrQuietZoneModules),
    ]) {
      expect(row.every((module) => module === "light")).toBe(true);
    }
    for (const row of rows) {
      expect(row.slice(0, qrQuietZoneModules)).toEqual(lightBorder);
      expect(row.slice(-qrQuietZoneModules)).toEqual(lightBorder);
    }
    const symbol = rows
      .slice(qrQuietZoneModules, -qrQuietZoneModules)
      .map((row) => row.slice(qrQuietZoneModules, -qrQuietZoneModules));
    expect(symbol).toEqual(
      encode(link, { border: 0 }).data.map((row) =>
        row.map((dark) => (dark ? "dark" : "light"))
      )
    );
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
