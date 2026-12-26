# Launch video

The launch film of Billy, 30 seconds at 60 frames a second, built with [Remotion](https://www.remotion.dev/docs). The camera looks down at one page of a notebook with a dot grid. A to-do list writes itself line by line. Billy interrupts the third line. He does each of the three tasks beside its line, goes back to its box, and checks it. Then he goes down the margin and checks the other 12 lines, faster and faster. The film ends below the list with the headline of the [site](../site/README.md).

```sh
pnpm --filter @repo/launch-video dev      # Remotion Studio, to look at each frame
pnpm --filter @repo/launch-video render   # writes out/billy-launch.mp4 (1920 by 1080)
pnpm --filter @repo/launch-video exec remotion render src/index.ts launch out/billy-launch-4k.mp4 --scale=2
pnpm --filter @repo/launch-video verify   # types and tests
```

The first render downloads a headless Chrome. `dev` and `render` write the sound first. The film and the sound are not in Git.

## Rules of the film

- Everything happens on one page. There is no title, no second page, and no introduction of Billy.
- The animation feels like a flipbook: Billy and the pictures change 12 times a second, and the drawing before shows through a little. The camera moves at the full 60 frames a second, and the paper and the dry ink stay still, so that the film does not shake.
- Billy does a task on the right, checks it on the left, and only then goes to the next line. For the first two tasks he crosses the page on his four feet, on top of the words. For the third task he leaps: one somersault to the right, and one leap back. Do not make him cross the page in the same way three times.
- Blue ink is the person and Billy. Red ink is what Billy adds to the list: a check, a choice, the reminder, and also the rays of his surprise. Only some pictures have color.
- The ink belongs to the paper: it bends with the waves of the page and misses its small low places. Paint all that is on the page before the surface, never after it.
- Write only things that Billy can do today, such as a mail, a look-up, a watch on a page, a plan, or a reminder. He cannot pay, order, or log in to a site. "Call the dentist" is the one exception, because Billy makes no phone calls yet.
- The third task shows that Billy thinks ahead. The person writes "Don't forget" and stops. Billy looks through a telescope, sees sun now and rain at 5 pm, and writes "umbrella" himself. Then he goes to the next line at once.
- There is no music. Each sound belongs to something in the picture: pencil, paper, paws, and an old phone.
- The headline and the line below it are the same as on the site. Change both together.

## Layout

- `src/story`: what happens and when. `cues.ts` holds each time in seconds, and `todos.ts` holds the words and their lines. Change the film here first.
- `src/actors`: Billy. `script.ts` holds his route and his acts, `entrances.ts` how he comes, runs, leaps, drops to a line, and goes, `pencil.ts` what he draws himself, and `performance.ts` plays the script.
- `src/list`: the handwritten list and the printed ending.
- `src/pictures`: what Billy makes beside each line.
- `src/ink`: words, print, and pictures as ink that is drawn again 12 times a second.
- `src/paper`: the notebook and the desk. `surface.ts` lays the flat page on the relief of `@repo/pen-paper`, with light from a window. The relief is calculated one time for each browser tab.
- `src/camera.ts`: the shots. `src/painter.ts` paints one frame in order.
- `sound`: writes `public/sound.wav` from the same story. `happenings.ts` lists each moment that makes a sound, `voices.ts` says how each moment sounds, and `mix.ts` puts all of them in a small room.

Each frame is a function of its time only, because Remotion renders the frames in any order. Billy has springs, so his full movement is calculated one time and then read by frame.

Render with the default graphics mode of Remotion. `--gl=swangle` gives the same picture, but it was about four times slower on a machine without a graphics card.

## Where things come from

- Billy is `@repo/pen-billy`, the same drawing as on the site.
- The handwriting and the surface of the paper are `@repo/pen-paper`. The site uses the same paper. The handwriting has [its own license](../../packages/pen-paper/src/OFL.txt).
- The colors of the ink, the paper, and the type are from `@repo/tokens`. `palette.ts` holds the other materials of the scene, such as the desk.
- The type is Newsreader from Fontsource.
- The sounds are short parts of public domain recordings. [The list of clips](sound/clips/README.md) names each source.
- Remotion is free for a person or a company of up to 3 people. A larger company needs [a license](https://www.remotion.dev/docs/license).
