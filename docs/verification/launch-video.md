# Launch video verification

Run `pnpm --filter @repo/launch-video verify`. It checks the types and runs the tests in `apps/launch-video/test`. The tests render nothing and need no browser, credentials, or network access, so they do not check the paper surface. They check:

- The film is 30 seconds long, each cue is in it, and the closing words stay for four seconds.
- The list is written line by line, and Billy is not on the page before he interrupts the third line.
- Billy goes to the box of a task and checks it before he starts the next task. He crosses the page on his feet, with his nose in front, for the first two tasks, and with one leap to each side for the third. He sits when he checks.
- He checks each to-do in order, after it is written.
- He sits on the line of a task while he works on it.
- He sees the sun and then the rain through his telescope before he writes the reminder, he looks at the word while he writes it, and he goes to the next line at once.
- The point of his pencil is on each check, on the circle around the house, and on the reminder while it is drawn, and the checks of the speed run only get faster.
- Billy lands on a new drawing and moves without a jump, and the camera moves without a jerk, shows him while he works, and stays on the page.
- Each moment has a sound, and the sound is as long as the film and never too loud.
- Dry ink stays almost still.
- The hand has a letter for each character, and refuses one that it does not know.
- A frame does not change when a different frame is read before it.

## Look at it

Run `pnpm --filter @repo/launch-video dev` for the Studio, or `render` for the film. The first render downloads a headless Chrome. Look at these places:

- Each word of the list is readable, and no picture covers a word.
- The paper has waves and a fine surface with light and shade, and no pattern that repeats. The ink bends with it, and each word stays readable.
- Billy runs on top of the words, and turns when he changes his direction. His somersault is easy to follow, and he lands on his feet.
- The telescope does not touch the house, and Billy does not cover the letters of "umbrella" while he writes them.
- In the run down the margin, Billy stays in the picture and the lines below him are written before he comes.
- The last frame works as a still picture.

Listen to the sound with headphones: each sound is at the same time as its picture, the pen is easy to hear, and no effect is much louder than the others.
