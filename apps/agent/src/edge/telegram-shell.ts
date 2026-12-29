const telegramWebOrigin = "https://web.telegram.org";

export const privateHeaders = { "Cache-Control": "no-store" };

export const telegramShellOf = (document: string, policy: string) =>
  new Response(document, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `${policy}; frame-ancestors ${telegramWebOrigin}`,
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      ...privateHeaders,
    },
  });
