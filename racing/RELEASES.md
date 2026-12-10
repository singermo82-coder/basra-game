# Releases

The live entry is `/basra-game/racing.html`. It is a **pointer**, about 1 KB, and it is the only file a
deploy writes. It redirects to one build folder: `racing/vNNN/index.html`.

Rules that keep a push from breaking anyone who is already playing:

1. A published `racing/vNNN/` is **immutable**. Never edit a file inside one, never push to one again.
2. A new build is a **new folder**: copy the code files (`game.js`, `three.module.min.js`, the loaders,
   `earn.js`, `daily.js`, `online.js`, `landmarks.js`, `commentary.js`), `racing.html` as `index.html`
   with `<base href="../../">` and its code refs pointed at `./racing/vNNN/`, plus its own `version.json`.
   Bump the build stamp in every place it appears.
3. Big assets (art, models, audio, fonts) are **not** copied per build: they stay at `racing/...` and are
   **append-only**. A changed asset gets a new filename (`egypt-v2.webp`), never an in-place overwrite.
4. Rollback is one line: change `V` in `racing.html` back to the previous folder. Nothing else moves.
5. A player already in a build stays there until they open the game again.

`v152` exists as the rollback target for the first cutover. `v153` is live.
