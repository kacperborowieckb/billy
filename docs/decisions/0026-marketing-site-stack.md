# 0026: Astro for the marketing site

Status: accepted

Date: 2026-11-21

This records how `apps/site` is built. It builds on [0001](0001-repository-foundation.md), which places the static marketing site in `apps/site`, and on the [design direction](../product/design-direction.md).

## Decision

- **Framework.** `apps/site` is an [Astro](https://docs.astro.build/) project with static output. Pages and sections are `.astro` files that render to plain HTML and CSS at build time. One script plays the conversations and moves Billy. No UI framework ships to the browser.
- **One screen.** Since 2026-12-25, at the owner's request, the site is one minimal page: a headline, six examples, and one chat window. Since 2026-12-26 it lies on a sheet of paper, like the launch video. It took the place of a long page with paintings, a WebGL shader, and a phone. Earlier sites are Git tags ([apps/site](../../apps/site/README.md)).
- **Design values.** Colors, type styles, radii, and durations come from `@repo/tokens/tokens.css`. Values only the marketing site needs are tokens too, with a usage note that says "Marketing site only". The site's tests refuse a hand-written color in its source.
- **Paper.** One canvas behind the page is the paper, with the WebGL 2 shader of `packages/pen-paper`, which the launch video also uses. Only Billy is drawn on it, so that his ink follows the waves and the tooth of the paper. All words and the chat window are plain HTML above it. Without WebGL 2 the canvas is a flat page. We also tried a handwritten list, a drawn window, and a dot grid. The owner chose the plain page.
- **Artwork.** The site draws Billy the Beaver in blue pen with the code of `packages/pen-billy`, which the launch video also uses, because he must walk, look, and act with the conversation. The pixel Billy of `@repo/mascot` stays the face of the app.
- **Components.** The page has only buttons, links, and text, so it uses built-in elements and no component library.
- **Motion.** The Web Animations API and CSS transitions move the messages. Billy has a small spring rig of his own. We removed the Motion library with the long page. Under reduced motion, each conversation shows its finished state.
- **Fonts.** Newsreader and Hanken Grotesk come from Fontsource packages and ship with the site, so that a visit sends no request to a font service.
- **Deploy.** The build output in `apps/site/dist` is served as static assets by a Cloudflare Worker with no code (`apps/site/wrangler.jsonc`), the same platform as `apps/agent`. Deploying is a separate, approved action; `verify` never deploys.

## Why

The design direction asks for plain, fast HTML that search engines can read, scripts only where something moves, and library components copied in one at a time (principle 4). Astro renders components to HTML at build time and ships no runtime by default, while still giving us components, scoped styles, and an asset pipeline. The first version used shadcn/ui, Tailwind CSS, React, and Motion. One screen with buttons and links does not need them. The repository is TypeScript throughout, and `astro check` type-checks the components.

Sources, read on 2026-11-21: [Astro documentation](https://docs.astro.build/), version 7.4.7 (released 2026-11-05).

## Revisit if

- The site needs pages that change per visitor, such as accounts or checkout. Those belong in `apps/platform` (0001), not here.
- The site needs a control that built-in elements do not give, such as a menu or a dialog with its own design. Then compare component libraries again.
