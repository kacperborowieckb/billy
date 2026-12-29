# Billy Page renderer

This package draws a **Billy Page** ([CONTEXT.md](../../CONTEXT.md)) from its layout and its named values. It has the first kit of parts and a bench that proves the page without a deploy. The reasons are in [0140](../../docs/decisions/0140-billy-pages-have-a-free-layout-with-a-kit.md) and [0141](../../docs/decisions/0141-a-billy-page-has-no-network-and-runs-no-script-of-billy.md).

The rules and the built status are in the area doc [Billy Pages](../../docs/areas/billy-pages.md).

## Draw a page

`@repo/billy-page` gives three documents from one `PageDrawing` (name, layout, sources, locale, time zone):

- `pageBodyDocument(drawing, appearance)`: the page itself.
- `livePageDocument(drawing, appearance)`: a document around the same page body, in a sandboxed frame. Use it in Telegram and in the app.
- `pageCopyDocument(drawing, form)`: the page as a dated copy for a `pdf` or a `picture`. It is light, has no controls, shows the full date at the foot, and keeps the address only of a link that is in the data. The `pdf` form has page breaks for paper.

`appearance` can force `theme` and `textScale`. Without it, the page follows the theme and the text size of the device.

The functions are pure and need no DOM, so the Worker, the app, and Node can call them.

Around a live page, two things connect it with its surroundings (`@repo/billy-page/live-page`):

- The window event `billy-page` tells `PageDrawn` (with the problems of the layout) or `OpenLink` (with one link that is in the data).
- `window.billyPage.showSources(sources)` replaces the named sources and keeps the others. The chosen tab, the sort, the search text, and the focus stay.

A copy is ready when its `html` element has `data-problems` and `data-drawn-width` is the width of the page. `drawnPageSelector(width)` from `@repo/billy-page/copy` is the selector for this. The same module has the viewport of each form and the paper. `data-tables` holds the tables of a copy as JSON (`PageTable`), with raw numbers, for a CSV. `data-drawn-height` is the full height of the page.

## Sources

Each source has a `label`, its `data` (JSON), `readAt`, and an optional `problem` in plain words. Code draws the time of each source, and each problem, at the foot of the page. The foot is outside the layout, and a style on the foot element cannot hide it. A layout can still hide it in other ways, for example when it changes the color tokens or cuts the page, so Billy must look at the picture.

A link of the data is a string that is one full `http` or `https` address. An address inside a longer text is not a link.

## Write a layout

A layout is HTML, CSS, and SVG. It can hold each form that the need asks for. It refers to values by name, and it runs no script. The renderer keeps the content of a `<form>` and removes the form, because a page sends nothing.

| Write | For |
| --- | --- |
| `{{race.day}}` | A value, in text or in an attribute. Text gets the number format of the Owner; an attribute gets the plain value. |
| <code>{{race.day &#124; date}}</code> | A format: `number`, `percent`, `date`, `day`, `time`, `datetime`, or `plain`. |
| `data-each="flat in flats"` | Repeats the element for each item, also in SVG. |
| `data-if="race.onPlan"`, `data-if="!race.onPlan"` | Keeps the element only when the value holds. An empty list does not hold. |

The colors, type, and spaces are the custom properties of [@repo/tokens](../tokens/README.md). The text sizes are in `rem` here, so they follow the person. The styles of a layout win over the styles of the kit. The kit gives headings, texts, lists, and parts their vertical space, so a plain layout reads well.

## The kit

| Part | Attributes |
| --- | --- |
| `<billy-number>` | `of`, `label`, `unit`, `format` |
| `<billy-progress>` | `of`, `target`, `label`, `unit`, `format` |
| `<billy-chart>` with `<billy-series of label>` | `of` (a list), `x`, `kind` (`bar` or `line`), `label`, `unit`, `format` (of `x`). [Names on the axis](#names-on-the-axis-of-a-chart). |
| `<billy-table>` with `<billy-column of label format>` | `of` (a list), `label`, `sort`, `filter` (the label of the search field). A column can hold its own markup with `item`. A long column label goes over more lines, so four short columns fit a phone. |
| `<billy-comparison>` with `<billy-fact of label format>` | `of` (a list of 2 to 4 things), `name` (the field with the name of a thing), `label`. The things stand next to each other, with one fact in each row. When a word does not fit its column, for example with large text, the things stand one below the other under each fact. A fact can hold its own markup with `item`. |
| `<billy-timeline>` | `of` (a list), `time`, `label`, `format`. Its content is the markup of one `item`. |
| `<billy-picture>` | `of` (a `data:image/` value), `alt`, `caption` |
| `<billy-tabs>` with `<billy-tab label>` | `label` |

`label` and `alt` are the names for a screen reader, so a part with no name is a problem. The renderer also reports an unknown value, a wrong type, and an unknown part. It draws "–" for a value that is not there.

### Names on the axis of a chart

- A day, `week of <day>`, a month (`2026-11`), and a moment in `x` are short on the axis and in the locale of the Owner: "30 Nov", "Nov". The formats `date` and `day` give the same short name. When two places would then have one name, the names tell more, such as the year. The table for a screen reader and the CSV have the full day.
- No name leaves the chart. When the names do not fit next to each other, only some of the dates and numbers show.
- When other names do not fit, a bar chart puts its bars one below the other, each with its full name and its value.

### No heading two times

When the nearest heading above a part has the same words as the label of the part, the page does not show the label. A screen reader and the CSV still get it. The first text below a heading, such as the first line of a Note, is hidden too when it only says the heading again. A text with a link always shows.

## The Telegram document

`telegramPageDocument()` from `@repo/billy-page/telegram-page` is the document that a Mini App opens. It holds no data. It sends the signed login data of Telegram to the paths that it gets, shows the last values, and then replaces each source with its current value. When the last values have an `update` state, it draws the Update bar below the page. The Share bar comes last: it sends the version, the form, and the read time and the problem of each shown source to `sharePath`, and says what came back. Both bars are outside the sandbox. `telegramPolicy` is its content security policy, for the response header. Its script is in `src/telegram`.

## The live view

`liveViewDocument()` from `@repo/billy-page/live-view` is the page that shows the open browser of a Background Job ([decision 0171](../../docs/decisions/0171-the-live-view-of-a-browser-task.md)). It holds no data and no Billy Page. The code is in `src/live-view`: `live-watch` holds the rules of the view (when a picture is old, what the view says, and Stop), which the app uses too (`@repo/billy-page/live-watch`), `live-requests` asks for the next picture, `picture-zoom` keeps the zoom and the place, and `live-screen` shows each state.

`bench/watch-live-view.ts` opens it at phone width, writes a picture of each change, and records a video. `pnpm control request --live-view --live-view-out <folder>` runs it.

## The page in the app

`@repo/billy-page/app-page` holds what the app puts around the live page in its web view. `appPageListener` sends each event of the page to the app, and `showSourcesScript(sources)` gives the page new values. `appPageEventOf` reads a message, `isLinkOfSources` checks a link again, and `staysInThePage` tells which addresses the web view may load. The bench uses the same functions.

## The bench

```sh
pnpm --filter @repo/billy-page bench packages/billy-page/bench/pages/every-part --out .scratch/page --theme dark
```

This writes `picture.png` at phone width and `report.json`. The report lists the requests that left the page (`reached`), the attempts that the browser stopped (`stopped`), the navigations, the links that the page asked to open, and the problems of the layout. `hostile` in place of the folder draws the hostile page. The default is the live page, and `picture.png` shows all of it. `--theme dark` draws it in dark. `--text-scale 1.6` draws it with larger text. A page with a part sized by the height of the screen (`vh`) can change its height with the screen. The bench then says that one picture cannot show it, and `--surface copy` draws it. `--surface copy` draws the dated copy, which is always light, so it refuses both options.

The command draws the page two times: one time for the picture and one time for the taps. After a picture, Chrome sends no tap to the sandboxed frame of a live page.

A page folder holds `layout.html` and `drawing.json`. Code calls the same bench with `openBench()` from `@repo/billy-page/bench`.

`--surface app` draws the page with the code of the app around it. `--engine webkit` uses WebKit in place of Chrome ([verification guide](../../docs/verification/billy-page.md#look-at-it)).

`--surface telegram` draws the page in the document that a Telegram Mini App opens. It takes `--theme`, but no `--text-scale`. An address of a running local Worker in place of the folder opens that page, with its launch fields after `#`.

`@repo/billy-page/bench/telegram-login` makes signed login data of a Telegram Mini App: valid, old, changed, and of another account.

`openBench()` draws a copy with `surface: "copy"` and `copyForm`, and gives its PDF (`print`) and its tables (`tables`). `bench/pages/flats` compares three things and has long names, weeks, and repeated headings. `bench/pages/long-report` is a page of more than three paper pages. `@repo/billy-page/bench/local-browser-run` answers the Browser Run actions of `apps/agent` with Google Chrome on this machine. The local Worker uses it.

The bench needs Google Chrome on the machine. It sends each request to a recorder on this machine, so nothing reaches the internet.

## Change the renderer

A part that must know its width draws with `drawWhenPlaced` (`src/body/draw-when-placed.ts`). It draws when the part has a width, also when a tab opens later, and again when the width changes.

`src/body` runs inside the sandbox, and `src/live` runs around it. `pnpm --filter @repo/billy-page build` writes both, with the hashes that the network block permits, to `src/generated`. Commit these files and never edit them by hand.
