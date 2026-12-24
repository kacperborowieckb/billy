# 0140: A Billy Page has a free layout with a kit, drawn as web content in each place

Status: accepted

Date: 2026-12-24

Issue [#1164](https://github.com/kacperborowieckb/billy/issues/1164), part 1 of spec [#1160](https://github.com/kacperborowieckb/billy/issues/1160). The repository owner chose the free layout with a kit on 2026-12-24. A rule with the mark "chosen in this record" comes from the work on #1164. Terms follow [CONTEXT.md](../../CONTEXT.md). The kit and the markup are in the [renderer guide](../../packages/billy-page/README.md).

## Decision

1. **The layout is free web content**: HTML, CSS, and SVG that Billy writes. No list of forms limits it.
2. **A kit helps.** It has the brand tokens in light and dark, and parts for numbers, charts, tables, progress, timelines, pictures, and tabs. The styles of a layout win over the styles of the kit.
3. **The layout and the data stay apart.** The layout refers to values by name. The renderer fills them in, formats them for the Owner, and reports a name or a type that does not fit.
4. **One renderer draws each place.** One page body is the live page in the app and in Telegram, and the source of each copy. Only the document around the body differs.
5. **Code draws the time of the values** (chosen in this record). The foot of each page names its sources, their times, and their problems. It is outside the layout, so Billy cannot forget it.

## Reasons

- The Owner wants the form that best serves the need, and a new need must not wait for code.
- With parts that work, a page costs fewer tokens, looks even, and is readable for a screen reader.
- New values need no model call, because the layout does not change with them.
- With two renderers, a page would look different in a PDF and in the app.

## Rejected options

- **A closed set of blocks with a native renderer**, the View spec candidate of [#565](https://github.com/kacperborowieckb/billy/issues/565). Each new need waits for code in two renderers.
- **A free layout with no kit.** Pages cost more and look uneven.
- **A template library**, for example Handlebars. The layout needs names, a repeat, and a condition. A library adds logic that a page must not have, and most libraries compile templates to code, which [0141](0141-a-billy-page-has-no-network-and-runs-no-script-of-billy.md) does not permit.

## Revisit if

- Real pages often need a form that HTML, CSS, SVG, and the kit cannot give.
- Billy often writes a part by hand that the kit has.
