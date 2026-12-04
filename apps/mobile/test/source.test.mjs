import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import nodePath from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

const sourceFiles = ["app", "src"].flatMap((folder) =>
  readdirSync(nodePath.join(root, folder), { recursive: true })
    .filter((file) => /\.tsx?$/u.test(file))
    .map((file) => nodePath.join(root, folder, file))
);

test("no color is written by hand in the app source", () => {
  for (const file of sourceFiles) {
    const text = readFileSync(file, "utf-8");
    assert.doesNotMatch(
      text,
      /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/u,
      `${nodePath.relative(root, file)} writes a color by hand`
    );
  }
});

test("the Expo config names the app and its icon file exists", () => {
  const { expo } = JSON.parse(
    readFileSync(nodePath.join(root, "app.json"), "utf-8")
  );
  assert.equal(expo.name, "Billy");
  assert.ok(existsSync(nodePath.join(root, expo.icon)), "icon file is missing");
});

test("the app uses Expo Router with a root layout and a home screen", () => {
  assert.ok(existsSync(nodePath.join(root, "app/_layout.tsx")));
  assert.ok(existsSync(nodePath.join(root, "app/index.tsx")));
});

test("the pairing is kept in the Keychain for this device only", () => {
  const store = readFileSync(
    nodePath.join(root, "src/pairing/pairing-store.ts"),
    "utf-8"
  );
  assert.match(store, /WHEN_UNLOCKED_THIS_DEVICE_ONLY/u);
  for (const file of sourceFiles) {
    const text = readFileSync(file, "utf-8");
    if (/deviceSecret/u.test(text)) {
      assert.doesNotMatch(
        text,
        /AsyncStorage|localStorage|expo-sqlite/u,
        `${nodePath.relative(root, file)} keeps the device secret outside the Keychain`
      );
    }
  }
});
