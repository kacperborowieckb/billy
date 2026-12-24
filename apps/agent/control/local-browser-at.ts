export const localBrowserAt = (url: string) => ({
  quickAction: async (action: string, options: object) =>
    await fetch(new URL(action, url), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(options),
    }),
});
