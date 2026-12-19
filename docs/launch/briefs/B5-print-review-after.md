# B5: Print, Review and After

Read `COMMON.md` first. Size: M. Needs L1.

## Goal

The last three screens. **Print** says how to print the part, and follows what the product really does. **Review** lists every choice with who made it and why, and holds the download. **After** tells the user how to hang the part.

Design: combined-spec §9, §10 and §12; fable-review §2 changes 1, 2, 6 and 10; review §3 B5.

## Scope

**Print**
- The default position is the file's own. skadify picks on-its-side by itself only when the hooks reach below the part (`defaultOrientation`).
- Skadis positions: `As in your file` · `On its side` · `As it hangs`. There is no "on its front".
- Each other position carries one line from the existing print lines (`printLine` in `strings.ts`). The slicer note is unchanged.
- Multiboard and openGrid: the verdict for the chosen position, from the existing plate lines. No three-way radio that changes nothing.
- A static picture per position. No board-to-bed animation, no computed support hatching.
- The narrower-hooks offer shows only where supports touch the hooks' sides (`widens`), unticked. Leaving that position clears the tick, with the note below.
- No bed-size error: the product knows no bed size.

**Review**
- One list. Each row: name, value, mark, one-line reason, `Change`.
- `Change` opens that step, and that step's primary button then reads `Back to the review`.
- Rows that need attention are open, with a red dot; all others are one line.
- Open rows: Fit when untested; Printing when supports are needed; Model when it could not be made solid; Hooks when a hook is red (the download is then disabled).
- Buttons: the 3MF download (primary) and the fit test download.
- Build failure: the error below, with the stage that failed.

**After**
- A hang guide per board, with static pictures and the same steps in words.
- The feedback link stays today's GitHub issue link (`src/app/feedback.ts`). No mailto.

## Copy

Print, Skadis:
- Question: `How will you print it?`
- Verdict: `Print it as it lies in your file. The hooks need supports; they do in every position.`
- Mark on the default: `Chosen for you: skadify never turns your part by itself.`
- Where the engine suggests the side: `Suggested: on its side. The hooks lie flat, their strongest way.`
- Narrower offer: `Make hooks 0.1 mm narrower`, with `Supports can leave hooks a little wide when printed on the side.` After a tested fit, instead: `Your fit test printed flat on the bed. On its side, supports can leave hooks a little wide.`
- When the tick is cleared: `Hooks back to their tested width.`
- Slicer note: `Turn supports on in your slicer. If it offers to turn the part, say no.`
- Primary: `Print it this way`

Print, Multiboard and openGrid:
- Small print: `skadify checks only what it added. Your own part may still need supports.`

Review:
- Heading: `Check before you download.`
- Rows: Board, Size, Side, Hangs, Use (not on slot boards), Hooks (named `Slots` on slot boards), Fit, Printing, File.
- File row: `3MF: 1 part with hooks attached`, `Chosen for you`, reason `opens in every common slicer`.
- Fit, untested: `Not tested on your board. Printers differ: print a short fit test first?` Buttons `Show me` · `Keep Normal`.
- Printing: `Turn supports on in your slicer.` Button `Got it`.
- Model, not solid: `This model has gaps skadify can't close. You can go on, but skadify cannot make the download for it yet.`
- Hooks, red: `One hook is not attached. Fix it`
- Build failure: `skadify could not add the hooks to this model. Nothing was downloaded.` with `Change Side`.
- Buttons: `Download 3MF for printing` · `Download the fit test piece`

After, Skadis:
- `Downloaded: <file name>. Two things left.` (`Three things left.` with a lock plug.)
1. `Print it as it lies in the file, with supports on.`
2. `Hang it: tip the top toward the board, push the hooks into the holes, lower it until it sits.`
3. Only with the lock layout: `Push a lock plug into each hole above the top hooks. Now it cannot lift off.` Then the anchor `Lock plugs that fit (MakerWorld, opens in a new tab)` to `https://makerworld.com/en/models/92747`, then `skadify has not test-printed these plugs.`

After, Multiboard and openGrid:
1. `Push Multiconnect snaps into your board where the slots sit.`
2. `Hold the part just above them and slide it down until it stops.`

After, every board:
- Fit untested, as an extra first line: `Not tested on your board: print a short fit test before the long print.`
- `Too tight or too loose? Come back and change Fit one step. Your answers are saved on this device.`
- `Tell us how it went`, and under it: `Opens a GitHub form in a new tab, filled in with your board and settings only. Your model is never attached.`
- Buttons: `Hang another part` · `Back to the review`

The file name on the After screen is shown from memory only. It is never stored.

## Files

`src/ui/steps/PrintStep.tsx`, `ReviewStep.tsx`, `AfterStep.tsx`, `src/app/copy/print.ts`, `review.ts`, `after.ts`, their css, static pictures under `src/ui/img/`, the Print and Review regions of `src/app/controller.ts`, `e2e/print.spec.ts`, `e2e/review.spec.ts`, `e2e/flowA/print.ts`, `e2e/flowA/review.ts`.

## Works with other landings

- B3a (layout kind, lock free height) and B4 (fit word, tested state) land beside you. Read their values from the store fields L1 defined. Where a field is still empty, the row shows the value today's app has, and you say so in your report.
- B3b sets the red-hook state. Your review row and the disabled download read it; you do not compute it.

## Acceptance

- E2E, both projects: every row's `Change` returns to the review; an untested fit shows the open row until a button is pressed; the Multiboard guide shows the snap steps and never says `hook`; the default Skadis position is the file's own.
- The lock-plug anchor has `rel="noreferrer noopener"` and the main frame never leaves the origin.
- Flow A adds: change position, tick narrower, both downloads, open the guide.

## May slip

Nothing here is on the slip list. If time runs short, the pictures become simpler before any row or step is dropped.

## Screenshots

Print on Skadis at the default; Print with the narrower offer; Print on Multiboard; Review with the Fit row open; Review with everything settled; After on Skadis; After with a lock plug; After on Multiboard.
