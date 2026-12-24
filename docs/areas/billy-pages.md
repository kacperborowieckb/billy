# Billy Pages

The rules that are true now for Billy Pages: pages that Billy makes for the Owner, with current values. The full design is spec [#1160](https://github.com/kacperborowieckb/billy/issues/1160). Terms follow [CONTEXT.md](../../CONTEXT.md).

Built: the page renderer, the first kit, and the bench ([#1164](https://github.com/kacperborowieckb/billy/issues/1164)). Not built: Billy makes, stores, and sends no page yet ([#1165](https://github.com/kacperborowieckb/billy/issues/1165)).

## The renderer

- One renderer draws a page from its layout and its named values. The same page body is the live page and the source of each copy.
- The layout is HTML, CSS, and SVG. It refers to values by name, and it can use the kit. The markup and the kit are in the [renderer guide](../../packages/billy-page/README.md).
- A value is always text and never markup. Numbers, days, and times follow the locale and the time zone of the Owner.
- A name that no source has, a wrong type, an unknown part, and a part with no name for a screen reader are problems that the renderer reports.
- The foot of the page names each source with its time and its problem. Code draws it, not the layout.

## Safety

- A page has no network, and its layout runs no script and has no frame of its own.
- A live page runs in a sandboxed frame. It cannot read or navigate the document around it.
- A page asks to open a link only when the Owner taps it and the link is in the data. The code around the page checks this again.
- Sort, filter, and tabs change only what the page shows, and store nothing.

## Proof

The bench draws a page to a picture and lists its requests with no deploy ([verification guide](../verification/billy-page.md)).

## Why

- [0140](../decisions/0140-billy-pages-have-a-free-layout-with-a-kit.md): a free layout with a kit, and one renderer for each place.
- [0141](../decisions/0141-a-billy-page-has-no-network-and-runs-no-script-of-billy.md): no network, links only from the data, and no script of the layout.
