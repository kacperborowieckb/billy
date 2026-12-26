# Pen Billy verification

Run `pnpm --filter @repo/pen-billy verify`. It checks the types and runs the tests in `packages/pen-billy/test`. The tests draw Billy with an ink that only records the lines, so they need no browser. They check that he stays on his canvas through each act, and that he gets on his feet to walk and sits down after it.

The tests do not judge how he looks. After a change, look at him in the two places that use him: the [site](site.md) and the [launch video](launch-video.md).
