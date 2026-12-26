# Pen paper verification

Run `pnpm --filter @repo/pen-paper verify`. It checks the types and runs the tests in `packages/pen-paper/test`. The tests need no browser. They check that the hand knows its letters and refuses a character that it does not know, that the same words at the same place always get the same strokes, that the words stay near their line and inside their width, and that strokes follow each other in order and without a pause.

The tests do not draw the paper, because the relief needs WebGL 2. After a change, look at it in the two places that use it: the [site](site.md) and the [launch video](launch-video.md).
