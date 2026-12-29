import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

import ts from "typescript";

const phoneParts = new URL("phone-parts.mjs", import.meta.url).href;

const partsOfPhone = new Set([
  "react-native",
  "react-native-reanimated",
  "react-native-safe-area-context",
  "expo-image",
  "expo-router",
  "@expo/ui/swift-ui",
  "@expo/ui/swift-ui/modifiers",
]);

const isPartOfPhone = (specifier) =>
  partsOfPhone.has(specifier) ||
  specifier.endsWith("/pairing/pairing-provider");

const sourceOf = (specifier, parentURL) =>
  [".ts", ".tsx"]
    .map((extension) => new URL(`${specifier}${extension}`, parentURL))
    .find((url) => existsSync(url));

registerHooks({
  resolve: (specifier, context, nextResolve) => {
    if (isPartOfPhone(specifier)) {
      return { url: phoneParts, shortCircuit: true };
    }
    const source = specifier.startsWith(".")
      ? sourceOf(specifier, context.parentURL)
      : undefined;
    return nextResolve(source?.href ?? specifier, context);
  },
  load: (url, context, nextLoad) => {
    if (url.endsWith("/theme.json")) {
      const theme = readFileSync(fileURLToPath(url), "utf-8");
      return {
        format: "module",
        source: `export default ${theme}`,
        shortCircuit: true,
      };
    }
    if (!url.endsWith(".tsx")) {
      return nextLoad(url, context);
    }
    const { outputText } = ts.transpileModule(
      readFileSync(fileURLToPath(url), "utf-8"),
      {
        compilerOptions: {
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ESNext,
        },
      }
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
