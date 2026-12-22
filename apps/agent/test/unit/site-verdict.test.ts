import { describe, expect, it } from "vitest";

import { verdictOfPage } from "../../browser-trial/site-verdict.ts";

const longText = "Wolne terminy na dziś. ".repeat(100);

describe(verdictOfPage, () => {
  it.each([
    {
      page: "with its own text",
      status: 200,
      text: longText,
      result: "opened",
    },
    {
      page: "that answers 403 first and then shows its own text",
      status: 403,
      text: longText,
      result: "opened",
    },
    {
      page: "that has the word captcha in a long text",
      status: 200,
      text: `${longText} reCAPTCHA`,
      result: "opened",
    },
    {
      page: "that asks for a human check with status 200",
      status: 200,
      text: "Verify you are human by completing the action below.",
      result: "blocked",
    },
    {
      page: "with status 403 and no text",
      status: 403,
      text: "",
      result: "blocked",
    },
    {
      page: "with status 403 and a block text in an unknown form",
      status: 403,
      text: "Sorry, you have been blocked. ".repeat(23),
      result: "blocked",
    },
    {
      page: "with status 405 and a human check in an unknown form",
      status: 405,
      text: "Let's confirm you are human. ".repeat(12),
      result: "blocked",
    },
    {
      page: "with status 200 and no text",
      status: 200,
      text: "",
      result: "failed",
    },
    {
      page: "at the address of a captcha that is in a frame",
      url: "https://shop.example/Captcha/Add?ReturnUrl=%2F",
      status: 200,
      text: "Przejdź dalej",
      result: "blocked",
    },
    {
      page: "with a short text and a note about reCAPTCHA",
      status: 200,
      text: `${"Open from 9 to 17. ".repeat(20)} This site is protected by reCAPTCHA.`,
      result: "opened",
    },
    {
      page: "with an error status and a short text",
      status: 404,
      text: "This page does not exist.",
      result: "failed",
    },
    { page: "with no answer", status: undefined, text: "", result: "failed" },
  ])(
    "gives $result for a page $page",
    ({ url = "https://shop.example/", status, text, result }) => {
      expect(
        verdictOfPage({
          url,
          ...(status === undefined ? {} : { status }),
          title: "",
          text,
        }).result
      ).toBe(result);
    }
  );
});
