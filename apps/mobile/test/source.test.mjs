import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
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

const contractsFiles = readdirSync(
  nodePath.join(root, "../../packages/contracts/src"),
  { recursive: true }
)
  .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
  .map((file) => nodePath.join(root, "../../packages/contracts/src", file));

const pageFiles = readdirSync(
  nodePath.join(root, "../../packages/billy-page/src")
)
  .filter((file) => file.endsWith(".ts"))
  .map((file) => nodePath.join(root, "../../packages/billy-page/src", file));

test("the app uses no array method that Hermes in Expo Go lacks", () => {
  for (const file of [...sourceFiles, ...contractsFiles, ...pageFiles]) {
    const text = readFileSync(file, "utf-8");
    assert.doesNotMatch(
      text,
      /\.(?:toSorted|toReversed|toSpliced)\(/u,
      `${nodePath.relative(root, file)} uses an array method that Hermes lacks`
    );
  }
});

test("the pairing is kept in the Keychain for this device only", () => {
  const storePath = nodePath.join(root, "src/pairing/pairing-store.ts");
  const store = readFileSync(storePath, "utf-8");
  assert.match(
    store,
    /keychainAccessible: SecureStore\.WHEN_UNLOCKED_THIS_DEVICE_ONLY/u
  );
  assert.match(
    store,
    /SecureStore\.setItemAsync\([\s\S]*?thisDeviceOnly\s*\)/u
  );
  assert.match(store, /SecureStore\.getItemAsync\([^)]*thisDeviceOnly\)/u);
  assert.match(store, /SecureStore\.setItemAsync\(\s*pairingKey,/u);
  assert.match(store, /SecureStore\.getItemAsync\(pairingKey,/u);
  const provider = readFileSync(
    nodePath.join(root, "src/pairing/pairing-provider.tsx"),
    "utf-8"
  );
  assert.match(provider, /from "\.\/pairing-store"/u);
  assert.match(provider, /await savePairing\(pairing\)/u);
  assert.match(
    store,
    /SecureStore\.deleteItemAsync\(pairingKey, thisDeviceOnly\)/u
  );
  assert.match(provider, /deletePairing,/u);
  assert.match(provider, /clearPhoneCache\(openPhoneCacheDatabase\)/u);
  assert.match(provider, /clearOpenedDocuments,/u);
  const openedDocumentPath = nodePath.join(root, "src/chat/open-document.ts");
  const phoneCachePath = nodePath.join(
    root,
    "src/chat/phone-cache-database.ts"
  );
  assert.match(provider, /clearOutboxFiles,/u);
  const outboxFilesPath = nodePath.join(root, "src/chat/attachment-store.ts");
  const storeFiles = new Set([
    storePath,
    openedDocumentPath,
    phoneCachePath,
    outboxFilesPath,
  ]);
  for (const file of sourceFiles.filter((path) => !storeFiles.has(path))) {
    const text = readFileSync(file, "utf-8");
    assert.doesNotMatch(
      text,
      /expo-secure-store|AsyncStorage|localStorage|expo-sqlite|expo-file-system/u,
      `${nodePath.relative(root, file)} stores data outside the pairing store, the opened documents, the outbox files, and the phone cache`
    );
  }
});

test("an opened document is one temporary file in the cache, and the next open or chat start deletes it", () => {
  const opener = readFileSync(
    nodePath.join(root, "src/chat/open-document.ts"),
    "utf-8"
  );
  assert.match(opener, /new Directory\(Paths\.cache, "opened-documents"\)/u);
  assert.doesNotMatch(opener, /Paths\.document|expo-secure-store|expo-sqlite/u);
  assert.match(opener, /export const clearOpenedDocuments/u);
  const chat = readFileSync(nodePath.join(root, "app/index.tsx"), "utf-8");
  assert.match(chat, /clearOpenedDocuments\(\)/u);
});

test("the phone cache opens only its own SQLite database and keeps no secret", () => {
  const database = readFileSync(
    nodePath.join(root, "src/chat/phone-cache-database.ts"),
    "utf-8"
  );
  assert.match(database, /from "expo-sqlite"/u);
  assert.doesNotMatch(database, /expo-secure-store|deviceSecret/u);
});

test("a page loads only itself in the web view and leaves nothing on the phone", () => {
  const users = sourceFiles.filter((file) =>
    readFileSync(file, "utf-8").includes("react-native-webview")
  );
  assert.deepEqual(
    users.map((file) => nodePath.relative(root, file)),
    [nodePath.join("src", "pages", "page-web-view.tsx")]
  );
  const webView = readFileSync(users[0], "utf-8");
  for (const setting of [
    /everyAddressReachesTheGuard = \["\*"\]/u,
    /originWhitelist=\{everyAddressReachesTheGuard\}/u,
    /onShouldStartLoadWithRequest=\{\(\{ url \}\) => staysInThePage\(url\)\}/u,
    /source=\{\{ html \}\}/u,
    /\bincognito\b/u,
    /cacheEnabled=\{false\}/u,
    /allowsLinkPreview=\{false\}/u,
    /dataDetectorTypes="none"/u,
    /mediaCapturePermissionGrantType="deny"/u,
    /isLinkOfSources\(sources, event\.url\)/u,
  ]) {
    assert.match(webView, setting);
  }
  const card = readFileSync(
    nodePath.join(root, "src/chat/page-card.tsx"),
    "utf-8"
  );
  assert.match(card, /cachePolicy="none"/u);
});
