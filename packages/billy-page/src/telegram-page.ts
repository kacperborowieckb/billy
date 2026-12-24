import { telegramScript } from "./generated/telegram.ts";
import { tokensStyle } from "./generated/tokens.ts";
import { escapeMarkup } from "./markup.ts";
import { telegramPolicy } from "./telegram-policy.ts";

export interface TelegramPageRoutes {
  readonly lastValuesPath: string;
  readonly currentSourcePath: string;
  readonly updatePath: string;
}

export { telegramPolicy } from "./telegram-policy.ts";

const style = `${tokensStyle}
html,body{margin:0;height:100%}
body{display:flex;flex-direction:column;height:100dvh;background:var(--color-surface);color:var(--color-ink)}
iframe{flex:1;min-height:0;display:block;border:0;width:100%}
p{margin:0;padding:var(--space-6) var(--space-5);font:var(--text-body)}
footer{display:flex;align-items:center;gap:var(--space-4);padding:var(--space-3) var(--space-5) calc(var(--space-3) + env(safe-area-inset-bottom));border-top:1px solid var(--color-line);background:var(--color-surface-raised)}
footer p{flex:1;padding:0;font:var(--text-body-strong);color:var(--color-ink-muted)}
button{min-height:var(--size-touch);padding:0 var(--space-5);border:0;border-radius:var(--radius-md);background:var(--color-forest);color:var(--color-on-forest);font:var(--text-body-strong)}
button:focus-visible{outline:2px solid var(--color-focus-ring);outline-offset:2px}
button:disabled{background:var(--color-surface-sunken);color:var(--color-ink-muted)}`;

export const telegramPageDocument = ({
  lastValuesPath,
  currentSourcePath,
  updatePath,
}: TelegramPageRoutes) =>
  `<!doctype html><html data-last-values-path="${escapeMarkup(lastValuesPath)}" data-current-source-path="${escapeMarkup(currentSourcePath)}" data-update-path="${escapeMarkup(updatePath)}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${telegramPolicy}"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Billy</title><style>${style}</style></head><body><p role="status">Opening the page…</p><script>${telegramScript}</script></body></html>`;
