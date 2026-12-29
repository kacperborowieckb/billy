# Billy Page renderer verification

Run `pnpm --filter @repo/billy-page verify`. It runs `tsc`, checks that `src/generated` is up to date, and runs the tests in `packages/billy-page/test`. The tests need Google Chrome on the machine (the GitHub runners have it). They need no credentials and no network: each request of a page goes to a recorder on this machine.

- `test/network-block.test.ts` draws the hostile page as a live page, as a copy, in Telegram, and in the app.
  - The page tries to load, send, and navigate in each way of `bench/hostile-page.ts`, also with private text in the host name, and the test taps each link and button.
  - No request reaches the recorder, and no frame opens an outside address.
  - The same page with the network block removed reaches the outside address in each way that loads, so the test fails when the block is gone. A new window has no such counter-check, because headless Chrome closes when a page opens one.
  - Only the link of the data asks to open. The code around the page refuses a link that is not in the data, also when the message comes from the page body.
  - The layout has no frame of its own, because Chrome connects to an `https` address of a frame that the policy stops.
  - The recorder does not see a DNS look-up. The renderer removes each element that asks for one, and it leaves no address in a link.
  - The page body cannot read the document around it, its storage, or its cookies.
- `test/kit.test.ts` draws the page with each kit part.
  - A live page and a copy show the same words.
  - Each part has a role and a name.
  - The page tells its full height, from which the agent draws each screen of it.
  - The text grows with the text size of the person, and the page has no sideways scroll at twice the size.
  - A table of four columns with long names fits the phone, and the names go over two lines.
  - The dates on the axis of a chart are short and in the locale of the Owner, and no name leaves the page, also at twice the text size. Each bar with a long name has its name, and a chart in a closed tab draws when the tab opens.
  - A comparison of three things stands side by side on a phone, and below each fact at twice the text size. No word is cut.
  - A label or a first text that repeats the heading above it does not show, and a screen reader still gets the name of the part.
  - Sort, filter, and tabs work, and new values keep the tab, the search text, and the focus.
  - The picture of the bench shows the whole page on the live, app, and Telegram surfaces, or says that it cannot. A surface refuses a theme or a text size that it cannot use.
  - A value is text and never markup, days follow the time zone of the Owner, a wrong name or type is reported, a style on the foot element cannot hide the time of the values, and a name in the layout cannot take the place of a part of the document.
- `test/telegram-page.test.ts` opens the Telegram document: a current value takes the place of the last one, a source that does not answer keeps its last value and says so, the page follows the theme of Telegram, and the hostile page reaches nothing and opens only the link of the data. Share sends the version, the read times, and the problems that the page shows, and shows the answer or the reason.
  - A research result with the text of a stranger opens only its own link, and not the links in that text or in the layout.
  - "Ask Billy about this page" asks for the question in the chat and then closes the page. When the chat did not get it, the page stays open and says so.
  - Update starts one time, is off while a job runs, says why no new result came, and does not show on a page with no research.
- `test/copy.test.ts` draws copies: the long page goes over more than one paper page, only a link of the data has an address, each tab shows, no control shows, and the tables have plain numbers. The look of the page breaks has no automatic check.
- `test/app-page.test.ts` opens the live page with the code that the app puts around it: a current value takes the place of the last one, only the link of the data opens, the web view may load only the page itself, and a message that the page does not send is ignored.
- `test/live-view.test.ts` opens the page of the [live view](agent.md#the-live-view) at phone width with touch: the whole page and the line, a zoom and a move that stay over a new picture, a lost connection that does not look live, the text with no browser, the end, a lost access that takes the picture away, and Stop.
- `test/telegram-login.test.ts` checks the maker of signed Telegram login data against a published example and against the check in the Telegram docs.

## Look at it

The bench draws a page at phone size and lists its requests with one command. Look at the picture in light, in dark, and with large text:

```sh
pnpm --filter @repo/billy-page bench packages/billy-page/bench/pages/every-part --out .scratch/page-light
pnpm --filter @repo/billy-page bench packages/billy-page/bench/pages/every-part --out .scratch/page --theme dark
pnpm --filter @repo/billy-page bench packages/billy-page/bench/pages/every-part --out .scratch/page-large --text-scale 1.6
pnpm --filter @repo/billy-page bench hostile --out .scratch/hostile
```

The command draws the live page, and `picture.png` shows all of it. A surface that cannot use `--theme` or `--text-scale` refuses the option ([renderer guide](../../packages/billy-page/README.md#the-bench)).

The bench also opens a page of a running local Worker when its address takes the place of the folder. `pnpm control request --open-page --open-page-out <folder>` does this ([agent guide](agent.md#billy-pages)).

The look of a page has no automatic check. The bench uses Chrome, so it does not prove how iOS and Telegram show a page.

`--engine webkit` runs the bench on WebKit, which is nearer to the web view of iOS. It needs the WebKit build of the installed `playwright-core` and its system libraries. On Ubuntu 26.04 it runs in the Playwright container image:

```sh
PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 PLAYWRIGHT_BROWSERS_PATH=<browser folder> pnpm --filter @repo/billy-page exec playwright-core install webkit
docker run --rm --init --network none -e PLAYWRIGHT_BROWSERS_PATH=/browsers -e INIT_CWD=$PWD -v <browser folder>:/browsers:ro -v $PWD:$PWD -w $PWD/packages/billy-page mcr.microsoft.com/playwright:v1.59.1-noble node bench/main.ts hostile --surface app --engine webkit --out .scratch/hostile
```

On 2026-12-24 the hostile page reached nothing and navigated nowhere on WebKit, and the page with each kit part drew with no problem.

## The real Browser Run

The automatic tests use Google Chrome on this machine. On 2026-12-24 a temporary Worker with only a Browser Run binding and a request recorder drew the hostile page as a PDF and as a picture, also with six ways to leave the page. The recorder got no request. With the network block removed it got 60, so the recorder works. The same Worker drew a report of six paper pages, a card picture, and a picture of 42,680 pixels. A second Worker repeated this with the drawing code of the look. It also drew the hostile page as a card picture and gave its tables, and the recorder got no request. It drew phone screens at the start, in the middle, and at the end of a page of 7,908 pixels. Each Worker was deleted after its proof.
