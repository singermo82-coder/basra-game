# cardlight proof runbook

Branch **cardlight** (pushed to origin, tools/ carries this note and frames.mjs) = **d85c8a2**, off tab65 (333f66f), buster **tab72**.
Diff: racing.html 4 lines, racing/game.js +17/-3. Two changes only:
1. card gate `if (el || nameNow()) return;` (was `seen()`) at racing/game.js:3199
2. `done()` refuses to close on an empty name (red border, refocus, return)

Not pushed. Live site is still e96fe6c (the tab65 pair). Reference branch `regress-fix` = 771a77a, also unpushed.

Baseline to beat (same harness, measured earlier tonight on tab65):
- normal CPU, 4G: menu 8.20 s, 1913 KB
- 6x CPU, 4G: menu 17.29 s, 1909 KB (splash painted 1.07, module 2.01, splash tappable 16.41)

## 0. Liveness check first (10 s)

If this fails, stop: the box is the problem, not the branch.

```bash
cd /home/sandbox/basra-game && git checkout -q cardlight && git log --oneline -1   # expect d85c8a2
cd /tmp/live
setsid nohup python3 serve.py /home/sandbox/basra-game 8095 </dev/null >srv8095.log 2>&1 &
sleep 1; curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8095/racing.html    # expect 200
```

Then a fresh Chrome (one per run, never reuse):

```bash
rm -rf /tmp/ch-9435; mkdir -p /tmp/ch-9435
setsid nohup google-chrome --headless=new --remote-debugging-port=9435 \
  --user-data-dir=/tmp/ch-9435 --no-first-run --no-default-browser-check --no-sandbox \
  --hide-scrollbars --window-size=390,844 about:blank </dev/null >/tmp/live/ch.log 2>&1 &
for i in $(seq 1 40); do curl -s -m1 localhost:9435/json/version >/dev/null && break; sleep 0.4; done
WS=$(curl -s localhost:9435/json | jq -r '.[]|select(.type=="page")|.webSocketDebuggerUrl' | head -1)
```

Unthrottled probe (should report 9 tiles within 2 s):

```bash
timeout 40 node probe.mjs "$WS" http://127.0.0.1:8095/racing.html
```

If the probe passes but the throttled runs stall, the box's CPU allowance is the suspect. Note for the record: the 156 leftover Chrome processes on this box are **zombies with PPID 1**, they use no CPU and no memory (110 MB used of 2 GB), so they are not the cause and cannot be reaped from here.

## 1. menu-ready at 6x CPU + 4G

```bash
CPU=6 timeout 90 node measure.mjs "$WS" http://127.0.0.1:8095/racing.html 4g /tmp/live/card6x.json
```

Pass: menu mark near 17.3 s. A "NAV HUNG / marks never reported" line means the harness, not the build; check the probe above and rerun on a fresh Chrome.

## 2. menu-ready at 20x CPU + Fast 3G

Fresh Chrome again (new `--user-data-dir`, same three commands), then:

```bash
CPU=20 timeout 120 node measure.mjs "$WS" http://127.0.0.1:8095/racing.html fast3g /tmp/live/card20x.json
```

This number has never been taken. If it does not reach the menu, that is a fail and it is reported as one.

## 3. Frames, both aspects

Fresh Chrome per aspect, fresh profile (the script clears nothing, so use a new `--user-data-dir` each time):

```bash
node frames.mjs "$WS" http://127.0.0.1:8095/racing.html phone 390 844 /downloads
node frames.mjs "$WS" http://127.0.0.1:8095/racing.html land  844 390 /downloads
```

Writes 5 shots per aspect: `1-card`, `2-name-typed`, `3-card-closed`, `4-country-tap`, `5-reload-no-card`, plus two console lines:

- `TAP label=... tile=... changed=true|false before=...` — true means the hero car art changed on tap **and** the env panel was no longer showing a busy state when it did.
- `RELOAD label=... ready=true cardShownAgain=false` — the card must not come back once the name is saved.

Each shot is time-boxed to 12 s and reports `SHOT FAILED` rather than hanging the run. Open every frame and look at it before attaching; do not attach a frame that was not inspected.

## Known harness traps

- One Chrome per run. A reused profile carries localStorage, which changes the card path.
- `Page.captureScreenshot` with the WebGL canvas visible has frozen this game before; that is a harness failure, say so, do not report it as a build failure.
- GitHub Pages serves the old build for 40-60 s after a push; verify served md5s with `?cb=<epoch>` before claiming anything is live.
- Nothing is pushed until the numbers and frames above exist.
