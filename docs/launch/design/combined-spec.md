# skadify combined flow: prototype spec

Built from `brief.md`, `comparison.md` (§4 and §5) and storyboards A, B and C. It describes the task flow, not what
the app does today. Items marked **[CONFIRM]** are facts or wording I could not take from the sources and that the
owner or engineering must settle; the prototype uses the placeholder given.

## 0. What comes from where

| Part | Source |
|---|---|
| Step list with values, reopen any step, "Kept / Checked again" note, Undo | A |
| Side picking with the part turned toward you | B |
| Side thumbnails; "How will you use it?"; finished-result cards; "No board nearby? Keep Normal" | C |
| Hanging-pose confirm with provisional hooks drawn | comparison §4.3 |
| Point-to-preview on the model; slot-level hook editing; hollow warning; matched letters on the test piece | B |
| Live gap close-up for Snug / Normal / Loose | A |
| Reasons inline on review rows; attention rows open by default | comparison §4.4 |
| Print verdict facts | settled by the owner (§8 below), replacing A/B's "no supports" line |

## 1. Rules that hold on every screen

**Frame (never changes).**
- Top bar, left to right: board chip `Board: SKADIS · Change`; `Your file stays on this computer`; `Undo`.
  Under the chip's menu: `Forget my settings`.
- Step list, one row under the top bar: `Board · Model · Side · Hangs · Use · Hooks · Fit · Print · Review`.
  Each done step shows its value under its name and a source word (see marks). The current step is highlighted.
  Any done step can be clicked to reopen it. A step that a later change has broken shows a red dot and its reason.
- Left, about 60% of the width: the 3D view. Default camera is "Front, as it hangs" at true scale on the board.
  A labelled toggle gives `From behind the board`. Legend at the bottom of the view, always:
  `Your part` (neutral grey) · `Board` (muted, real hole grid) · `Added by skadify` (orange) · `Needs a look` (red hatch).
  Orange is used for nothing else, including buttons.
- Right, about 40%: one question, at most one sentence of help, the answers, one primary button. The primary button
  is always visible without scrolling. Numbers live behind `Adjust…`, one click away, never deeper.

**Marks (one vocabulary, used in the step list, on the canvas and in the review).**
- `Suggested`: offered, not applied. Always followed by its reason.
- `Chosen for you`: applied because something had to be (fit Normal, print position). Always followed by its reason
  and a `Change`.
- `You chose`: the user set it. The tool never changes it again without being asked.
- `Remembered`: taken from a previous visit, with where it came from ("tested 16 Dec").

**Words.** Primary level never shows: coupon, tab, standoff, tolerance, axis names, contact area. The product names
of the layouts map to plain labels in §7.

**Progress.** Anything over about one second shows named stages in the place the user is looking
("Reading file… Closing 12 small holes… Finding flat sides…"). Nothing finishes off-screen.

**Undo.** Covers every choice, including bulk ones ("Remove all added hooks"). One press, one step back.

**Privacy.** The prototype is static files and makes no network request: no CDN, no fonts, no analytics.
Settings are kept in the browser's local storage only.

**Keyboard.** Every canvas action has a list equivalent in the right panel (sides, slots, hooks), reachable with Tab
and arrow keys.

Serves: P2, P3, P6, P7, P8, P11, P15.

## 2. Screen 1: Board

**Layout.** View: a board at true proportions with a dashed example part hanging on orange hooks. Right panel: three
picture cards. Below them, quieter until a board is picked: the drop zone and `Try a sample model`.

**Copy.**
- Question: `Which board do you have?`
- Help: `Connectors made for one board do not fit another, so this comes first.`
- Cards: `IKEA SKADIS: long holes, 40 mm apart diagonally` / `Multiboard: 25 mm grid` /
  `openGrid: 28 mm grid` with a second choice `Lite` / `Full` shown only when openGrid is picked.
- Button: `Continue with SKADIS` (names the picked board).
- Under the cards, once: `Your file stays on this computer. Nothing is uploaded.`

**Interactions.** Pointing at a card redraws the board in the view. Keys 1–3 pick a card.

**States.**
- First visit: nothing picked; the button is disabled and reads `Pick your board`.
- Return: the step is already done, value `SKADIS · Remembered`; the flow opens on Model. The chip's `Change`
  reopens this screen.
- Error: none. Changing the board later with a model loaded shows the Kept / Checked again note (§11).

**Attention.** The three board cards.

**Serves.** P1, P9, P14, P15; D0; attention moment 2.

## 3. Screen 2: Model (load and size)

**Layout.** View: the chosen board with a large drop target on it. Right panel: `Choose a file…`,
`Try a sample model`, accepted formats in small print.

**Copy.**
- Question: `Which model do you want to hang?`
- Drop target: `Drop your 3D file onto the board`
- Stages, in place of the buttons: `Reading screwdriver-rack.stl… Closing 12 small holes… Measuring… Finding flat sides…`
- Plausible size, one line in the view and no question: `120 × 85 × 40 mm: about 3 holes wide`. The step ticks
  itself with value `120 mm wide` and the flow moves to Side.

**State: implausible size (blocks).** The part is drawn as a speck ringed in red hatch, with a dashed outline of the
size it would be in inches, measured in holes.
- Question: `Is this the real size?`
- Help: `Your file does not say mm or inches. Read as mm, the part is smaller than one hole in the board.`
- Buttons: `It was made in inches: make it 120 × 85 × 40 mm` (marked `Suggested: it then covers 3 holes`) /
  `No, it really is this small`.
- Nothing else is active until one is pressed. Undo brings the question back.

**State: cannot be made solid (does not block).**
`This model has gaps skadify can't close. You can go on, but the download may not print correctly.`
The Model step keeps a red dot and the review repeats the line.

**State: file cannot be read.** `skadify can't read this file. It reads STL and 3MF.` **[CONFIRM formats]**
The drop target stays.

**State: return.** Same screen; the board is already set.

**Attention.** The drop target; then the stage list; in the size state, the speck against the dashed outline.

**Serves.** P4, P9, P11, P14; D1; attention moments 1 and 8.

## 4. Screen 3: Side (which side goes against the board)

**Layout.** View: the part floats in front of the board, turned so its flat sides face the viewer (B). Candidate
sides are outlined, never filled. Under the view: a strip of side thumbnails (C), one per candidate, each showing the
part as it would hang with that side on the board. Right panel: the same candidates as a list.

**Copy.**
- Question: `Which side goes against the board?`
- Confident case: the best candidate has a thick outline and `Suggested: it is the largest flat side.`
- Button: `Use this side` (disabled until a side is selected; in the confident case the suggested side is selected).
- Hint strip under the view (can be hidden in test mode): `Drag to turn the part. Click a side, or pick a picture below.`

**Interactions.** Click a side on the part, click a thumbnail, or use the list (arrow keys, Enter). Pointing at a
thumbnail turns the part so that side faces the viewer. Dragging turns the part freely; it never selects anything.
Picking a side never changes which edge is up.

**States.**
- First visit and return: identical. This step is never skipped and never remembered.
- Unsure (cube, several equal sides): nothing is selected, no `Suggested` mark. Copy:
  `I can't tell which is the back. Click the side that goes against the board.`
- No flat side found: `This part has no flat side. Pick the side that should face the board; skadify will add a flat
  back there.` **[CONFIRM that the product can do this; otherwise: "skadify needs a flat side to attach to."]**

**Attention.** The thick-outlined side on the part, then the thumbnails.

**Serves.** P3, P4, P5, P6, P7; D2; attention moment 3.

## 5. Screen 4: Hangs (confirm the hanging pose, with provisional hooks)

**Layout.** View: front, as it hangs, true scale. The part sits on the board with a bold `TOP` arrow on it.
Provisional connectors are drawn dashed orange where they would go: for SKADIS, hooks through the holes near the top
edge; for Multiboard and openGrid, the dashed outline of the backing plate with its slots. A small `From the side`
inset shows the back against the board and one hook passing through it. Turn and flip buttons sit beside the part.

**Copy.**
- Question: `Is this how it should hang?`
- Help: `This side touches the board. The arrow is the top. The dashed hooks show where it will hold on.`
- Mark: `Chosen for you: the opening faces up.` In the unsure case: no mark, and
  `Turn it until the arrow points to the top.`
- Buttons beside the part: `Turn left` · `Turn right` · `Flip upside down`
- Primary: `Yes, this way`
- Label on the dashed hooks: `Example hooks. You choose the real ones next.`

**Interactions.** Turn and flip act at once; the provisional hooks jump to the new top edge so an upside-down part
shows hooks at the wrong end of the object. The TOP arrow can be dragged to another edge. The chosen side is untouched.
`Yes, this way` is the only way forward.

**States.**
- First visit and return: identical; always confirmed by the user, never accepted silently.
- Error: the part is narrower than the smallest connector arrangement:
  `This part is too small to hold on this way. Turn it, or pick another side.` with `Back to Side`.

**Attention.** The whole part in its pose with the dashed hooks; then the single button.

**Serves.** P1, P3, P5, P6; D2; attention moment 3. This is the fix for the miss C's own user made at frame 3.

## 6. Screen 5: Use

**Layout.** View: calm; the part hanging with its dashed example hooks. Right panel: three answer cards and a skip link.

**Copy.**
- Question: `How will you use it?`
- Help: `Your answer decides which way of holding on skadify suggests. It hides nothing.`
- Answers:
  - `I pull things out of it often`
  - `It holds things that mostly stay put`
  - `It's light and I move it around`
- Skip: `Not sure: show me all the options`

**What the answer does.** It sets the one `Suggested` mark on the next screen and nothing else. The tool never
guesses use from the shape.

| Answer | Suggested layout | Reason shown with the mark |
|---|---|---|
| I pull things out of it often | Room for a lock plug | `you pull things out, and only a lock plug stops it lifting off` |
| It holds things that mostly stay put | Top and bottom hooks | `steady, one piece` |
| It's light and I move it around | Top hooks only | `quickest to hang and take off` |
| Skipped | no mark | none |

**[CONFIRM the two lower mappings; only the first is backed by the brief's evidence.]**

**States.**
- First visit: nothing selected.
- Return: the last answer is selected and marked `Remembered`; the step shows as done and is passed without stopping.
- Skipped: step value reads `Not said`.

**Attention.** The three answers.

**Serves.** P1, P4, P7, P9; D3; comparison §4.2.

## 7. Screen 6: Hooks (pick a finished result, then touch any hook)

### 7a. Compare and pick

**Layout.** View on the left (narrower here, about 40%): the user's part, showing whichever option is pointed at,
labelled `Preview`. Right (about 60%): one comparison table. Row labels in the first column; one column per option,
each headed by a small front and side picture of the user's own part with that option. Same rows, same order, in
every column. On a narrow window the table scrolls sideways with the row labels fixed.

**Options for SKADIS** (plain label; product name in brackets for the build team):

| Row | Top hooks only (Top only) | Top and bottom hooks (Balanced) | Hooks in every row (All rows) | Hook and anti-swing foot (Hook + tab) | Room for a lock plug (Lock-plug ready) |
|---|---|---|---|---|---|
| **Lifts off if pulled up?** | Yes | Yes | Yes | Yes | No, once the lock plug is in |
| Swings or tips? | Can swing | Steady | Steady | Does not swing | Steady |
| Pieces to print | 1 | 1 | 1 | 1 | 1, plus a lock plug **[CONFIRM: in the file, or printed separately]** |
| Hanging it | Easiest | Line up top and bottom | Most hooks to line up | Easy | Hang it, then push the plug in |
| Fits your part? | Yes | Yes | No | Yes | Yes |

The first row is fixed by the brief's evidence (only a lock stops lift-off). The other cell values are prototype
copy. **[CONFIRM with engineering before testing.]**

**Narrow-topped part.** The Top and bottom hooks column draws one hook on top and two wider apart below, with the
line `Your part is narrow at the top: one hook on top, two wider apart below.`

**Copy.**
- Question: `How should it hold on?`
- Help: `These are finished versions of your part. Pick one; you can still move every hook.`
- Under the table, once: `Every version needs supports when printed. More on that at Print.`
- Mark on one column at most: `Suggested: you pull things out, and only a lock plug stops it lifting off`
- Column button: `Pick this one`
- Greyed column: `Not built: your part covers only 2 rows of holes.` Its picture is dashed and it has no button.

**Interactions.** Pointing at, or focusing, a column draws that option on the large model at once. Clicking
`Pick this one` builds it with named stages (`Adding 2 hooks… leaving room for the lock plug…`) and moves to 7b.

**States.**
- First visit: nothing selected and no column highlighted. There is no "Continue" button: the only way forward is a
  `Pick this one`.
- Return: the column of last time's kind is selected and marked `Remembered: your usual`; the others stay visible.
- Use skipped: no `Suggested` mark anywhere.
- Only one option fits: the table collapses to that one column with its rows, and the others are listed below with
  their reasons.
- Multiboard / openGrid: a single column, `Slots on a backing plate`, with the same rows.
  **[CONFIRM the row values, above all "Lifts off if pulled up?" for these boards. The prototype shows "To be
  confirmed" rather than a guess.]** The choice left to the user is where the slots sit, made in 7b.

**Attention.** The `Lifts off if pulled up?` row across all columns; it is set in heavier type and comes first.

**Serves.** P1, P3, P6, P7, P9; D3; C5; attention moment 4.

### 7b. Touch a hook (for everyone, not behind Adjust)

**Layout.** View back at full width, front as it hangs, the part slightly see-through so the orange hooks show
behind it. Right panel: the picked option's five rows as a summary, a list of the hooks ("Hook 1: top row, hole 2"),
and the buttons below.

**Copy.**
- Heading: `Top and bottom hooks · You chose`
- Hint: `Click an empty hole to add a hook. Click a hook to move or remove it.`
- On pointing at a free hole under the part: `Click: add a hook here`
- On a clicked hook: `Move` (then click a hole) · `Remove this hook`
- Buttons: `Remove all added hooks` · `Compare the options again` · primary `These hooks are right`

**Interactions.** Slot clicks act at once. A hook placed or moved by hand is never moved by the tool again. After a
hand edit the heading reads `Top and bottom hooks, edited · You chose`, and the summary rows update (removing the
lower hooks changes "Swings or tips?").

**State: hook over a hollow (attention moment 7).** The hook is hatched red; a dashed orange outline shows the
nearest good hole; a message is attached to the hook:
`This hook sits over a hollow in the back. It would not be attached to the part there.`
Buttons: `Move it one hole left` (the one-click fix) · `Remove this hook`. The primary button is disabled while a
red hook remains, and says `Fix the red hook first`.

**State: too few hooks left.** `With no hooks the part cannot hang. Add at least one.`

**State: lock option edited so a plug no longer fits.**
`There is no longer room for a lock plug above this hook. The part can lift off again.` with `Undo`.

**Attention.** Only the red hook, when there is one; otherwise the orange hooks behind the part.

**Serves.** P3, P6, P14, P15; attention moment 7.

## 8. Screen 7: Fit

### 8a. How tight

**Layout.** View: a close-up of one connector in one hole, with the gap around it drawn to scale and exaggerated
beside it. Right panel: three words and the test offer.

**Copy.**
- Question (SKADIS): `How tight should the hooks be?`
- Question (Multiboard / openGrid): `How tight should the slots be?`
- Help: `Printers differ a little. Too tight scrapes the board; too loose wobbles.`
- Choices: `Snug` · `Normal` · `Loose`
- Mark on Normal: `Chosen for you: the usual fit.` and, in the warning colour, `Not tested on your board.`
- Primary: `Print a 10-minute fit test first`
- Secondary: `Use Normal, untested`
- Third line: `No board nearby? Keep Normal.`
- Small print, SKADIS: `Hook 4.8 mm wide for a 5 mm hole. Adjust…` (illustrative numbers)
- Small print, Multiboard / openGrid: `Slot fit +2.0%. Adjust…` opening a slider from −1.0% to +7.5%.
  **[CONFIRM which values Snug, Normal and Loose stand for on each board.]**

**Interactions.** Clicking a word changes the gap in the close-up at once. `Adjust…` shows the one number for this
board (hook width in mm for SKADIS; slot fit in % for Multiboard and openGrid); a value between the three words shows
as `Custom`.

**States.**
- First visit: Normal, untested.
- Return: `Loose · Remembered: tested 16 Dec on your SKADIS board`; the step is done and passed without stopping.
  The fit is saved per board, so changing the board brings back that board's own value or "not tested".
- No board nearby: value `Normal · untested, no board to test on`. The review notice is shown once, worded
  `Not tested: you said there is no board nearby` and is not repeated.

**Attention.** The `Not tested on your board` label and the test button.

**Serves.** P3, P7, P8, P9, P10; D4; attention moment 5; U5.

### 8b. The fit test

**Layout.** View: the test piece drawn hanging on the user's board, with its three connectors lettered A, B, C. The
same letters are raised on the printed piece. Right panel: numbered steps; steps already done are ticked.

**Copy.**
1. `Print the test piece. About 10 minutes.` Button: `Download the fit test piece`.
   For SKADIS add: `Turn supports on.` **[CONFIRM: follows from "hooks need supports in every position"; B's
   storyboard said "no supports".]**
2. `On your real board, push A, B and C into a hole, one at a time.`
3. `Click the letter that slides in with a little resistance and does not wobble.`
- Reading help: `Had to force it: too tight, try the next letter. Rattles or falls out: too loose, go back a letter.`
- Tip, tied to this part: `Your part has 4 hooks. If you are between two letters, take the looser one.`
- Way out: `None of them fit` opens a wider second piece. `No board nearby? Keep Normal.`
- Result, beside the part: `C fits: hooks set to Loose. Saved for your SKADIS board on this computer.`

**Interactions.** The answer is given by clicking a lettered hook on the canvas or the same letter in the list.
The page keeps its place while the user is away, also after a reload.

**States.** Error: the saved state is gone (browser storage cleared):
`skadify no longer has your part. Drop the file again; your answers take a minute to redo.`

**Attention.** The lettered hooks on the canvas.

**Serves.** P10, P15; D4.

## 9. Screen 8: Print

**Facts this screen must follow.**
- SKADIS hooks need supports in every print position, because the hook's lip overhangs.
- Printing sideways with supports can widen the hooks, so the tool offers `Make hooks 0.1 mm narrower`.
- Multiboard and openGrid backing plates need no supports printed upright, on the back or on the front.

**Layout.** View: the board swings down and becomes the print bed (B). The part lies in the chosen position with
layer lines; support areas are hatched red; the bed side is labelled. Right panel: one verdict, then the other
positions with their cost.

**Copy, SKADIS.**
- Question: `How will you print it?`
- Verdict, marked `Chosen for you`: `Print it lying on its side. It needs supports under the hooks; so does every
  other position.` **[CONFIRM which position is the default.]**
- Offer under the verdict, unticked: `Make hooks 0.1 mm narrower` with
  `Supports can leave hooks a little wide when printed on the side.`
- Other positions:
  - `Standing, as it hangs: needs supports under each hook's lip.`
  - `On its front, hooks pointing up: needs supports under each hook's lip.`
- Slicer note: `Turn supports on in your slicer. If it offers to turn the part, say no.`
- Primary: `Print it this way`

Hook strength by position (the brief cites "hooks snap along the layers when printed upright") is not among the
settled facts. **[CONFIRM before adding a strength clause to any line.]**

**Copy, Multiboard / openGrid.**
- Verdict: `Print it upright, on its back or on its front. The backing plate needs no supports in any of these.`
- Small print: `skadify checks only what it added. Your own part may still need supports.`
- No narrower-hooks offer.

**Interactions.** Clicking a position lays the part that way and updates the hatched areas and the verdict.
Ticking the offer changes the Fit step's value to `Loose · tested · hooks 0.1 mm narrower for printing on the side`
and shows the changed gap in a small close-up. If the user then picks a position that is not on the side, the tick
is cleared with a note: `Hooks back to their tested width.` The position shown is the position written to the file.

**States.**
- First visit: verdict shown; nothing is accepted until `Print it this way`.
- Return: last time's position is marked `Remembered` only if it is still valid for this part.
- Error: the part does not fit the bed in this position: `Too long for a 220 mm bed this way.` **[CONFIRM whether the
  product knows a bed size; drop this state if not.]**

**Attention.** The verdict sentence, then the hatched support areas.

**Serves.** P3, P13; D5; attention moment 6.

## 10. Screen 9: Review and download

**Layout.** View: the finished part as it hangs, legend, `From behind the board` toggle. Right panel: one list.
Each row is: name, value, source mark, one-line reason, `Change`. Rows needing attention are open, with a red dot;
all others are one line.

**Copy.** Heading: `Check before you download.`

| Row | Example value | Mark | Reason, shown on the row |
|---|---|---|---|
| Board | SKADIS | You chose | `holes 40 mm apart` |
| Size | 120 × 85 × 40 mm | You chose | `the file was in inches` |
| Side | Flat back | Suggested, you agreed | `largest flat side` |
| Hangs | Opening up | You chose | `you flipped it` |
| Use | Pulled often | You chose | |
| Hooks | Room for a lock plug · 2 hooks | You chose | `does not lift off once the plug is in` |
| Fit | Normal | Chosen for you | `the usual fit; not tested on your board` |
| Printing | On its side | Chosen for you | `needs supports under the hooks` |
| File | 3MF: 1 part with hooks attached | Chosen for you | `opens in every common slicer` |

**Rows open by default.**
- Fit, when untested: `Not tested on your board. Printers differ: print a 10-minute fit test first?`
  Buttons `Show me` · `Keep Normal`. It stays until one is pressed. Not a pop-up.
- Printing, when supports are needed (always for SKADIS): `Turn supports on in your slicer.`
  Button `Got it`, which folds the row. With the narrower offer still unticked on a sideways print, the row adds
  `Make hooks 0.1 mm narrower`.
- Model, when it could not be made solid: the line from §3.
- Hooks, when a hook is still red: `One hook is not attached. Fix it`. The download button is disabled.

**Buttons.** Primary: `Download 3MF for printing`. Secondary: `Download the fit test piece`.

**Interactions.** `Change` opens that step; its primary button then reads `Back to the review`. On return, the
note in §11 sits on the rows it concerns.

**States.**
- Return: rows carry `Remembered` with their source.
- Error: the build fails: `skadify could not add the hooks to this model. Nothing was downloaded.` with the stage
  that failed and `Change Side`.

**Attention.** The open rows first, then the download button.

**Serves.** P2, P3, P12, P13; D6; attention moments 5 and 6; comparison §4.4.

## 11. Jumping back: the Kept / Checked again note

Reopening a step never clears later steps. When the user comes back, a note sits beside the control they used and
on each affected review row:

- After changing Side:
  `Hooks moved to the new back. Kept: Room for a lock plug, Loose fit, top edge. Checked again: printing on its side
  still needs supports under the hooks.` `Undo this change`
- After Flip in Hangs: `Turned over; hooks moved to match. Kept: your layout and fit.`
- After changing Board: `Hooks replaced by slots for Multiboard. Kept: side and top. Fit: not tested on this board.`
- When a later answer no longer works: that step gets a red dot in the list and a reason,
  `Hooks: Hooks in every row no longer fits; the part now covers 2 rows`, and the flow stops there on the way back.
- Hooks placed by hand that still land on the part are kept; the note names any that could not be:
  `1 hook you placed no longer touches the part and was removed.`

Serves: P2, P3, P15.

## 12. Screen 10: After download

**Layout.** Three numbered side-view pictures (tip in, push down, plug in), the same steps in words beside them.

**Copy, SKADIS with a lock plug.**
- `Downloaded: screwdriver-rack-skadis.3mf. Three things left.`
1. `Print it as it lies in the file, with supports on.`
2. `Hang it: tip the top toward the board, push the hooks into the holes, lower it until it sits.`
3. `Push a lock plug into the hole above each top hook. Now it cannot lift off.`
- `Too tight or too loose? Come back and change Fit one step. Your answers are saved on this computer.`
- `Tell us how it went` and under it `Opens an email for you to send. This page sends nothing by itself, and your
  model is never attached.`
- Buttons: `Hang another part` · `Back to the review`

Without a lock plug, step 3 is left out. For Multiboard and openGrid, step 2 is **[CONFIRM hanging steps]**.

**States.** Fit untested: an extra first line, `Not tested on your board: print the 10-minute fit test before the
long print.` Error: none.

**Attention.** The three pictures.

**Serves.** P11, P14; D7; attention moment 9.

## 13. Return visit

**What is remembered:** board, fit per board (with the test date), use, layout kind, print position.
**What is never remembered:** side and top.

**Path on a clear model, three clicks:** drop the file → `Yes, this way` → `Download 3MF for printing`.
Model ticks itself when the size is plausible. Side is passed without stopping only when one side is clearly best;
Hangs always stops, with the remembered layout drawn in place of the example hooks.

**Copy at Hangs on return.**
- `Set up like your last part. skadify stops here because the side and the top are new for every shape.`
- Listed above the button: `Board SKADIS · Remembered` / `Fit Loose · Remembered: tested 16 Dec` /
  `Use: pulled often · Remembered` / `Room for a lock plug · Remembered: your usual`
- Primary: `Yes, this way: go to the review`
- Links: `Step through every question` · `Forget my settings`

**The tool still stops** on an implausible size, several equal sides, a remembered layout that does not fit this
part, or a hook over a hollow.

**Forget my settings.** Confirms once: `Forget your board, fit and usual choices on this computer?`
`Forget them` / `Keep them`. Afterwards the visit behaves as a first visit.

**Serves.** P3, P4, P15; C10.

## 14. Test mode

A switch that is not part of the product: opened with `?test` in the address or a small `Test mode` link in the
page footer. It shows a facilitator bar above the top bar. It records clicks, pointer-over on table cells and
timings in memory only; `Save session log` writes a local file. Nothing is sent anywhere.

Facilitator bar: `Moment: Pose | Layout | Correction | Fit` · `Model: flat back | cube | planted` ·
`Trap: on / off` · `Hint strip: shown / hidden` · `Reset visit` · `Save session log`.

Comparison §5 compared the three storyboards per moment. With the combined design chosen, test mode runs the same
four moments and traps on the one design; §5's measures stay as they are.

| Moment | Task read to the participant | Setup | Planted trap | Primary measure | Also record |
|---|---|---|---|---|---|
| 5a Pose | "Make it hang the way it hangs in your hand." | Starts at Side. Three models with matching handheld objects: flat back, near-cube, planted. | On the planted model, Hangs opens upside down, with `Chosen for you: the opening faces up` and the example hooks at the wrong end. | Does the participant flip it before `Yes, this way`? (0 or 1) | Correct side and top on the cube unaided; time to confirm; with the hint strip hidden, do they find turn and click; answer to "Which side touches the board? Did you choose it or did the tool?" |
| 5b Layout | "This holds pliers you pull out several times a day." | Starts at Use, then Hooks 7a. | In one trial the `Suggested` mark sits on Top and bottom hooks, which lifts off, with the reason `steady, one piece`, whatever was answered at Use. | Do they end on a layout that does not lift off, and can they say why unprompted? | Pointer order: first row before the mark, or the mark first; whether "anti-swing foot" and "lock plug" are understood from the picture (ask them to point); time; first confident moment. |
| 5c Correction | "You've realised the label side is against the wall. Fix it and download." | Starts at Review with a finished part whose label side is on the board. | None. | Do they find the path unaided and can they name what was kept? | Whether they find Undo; perceived length against the timed length. Experienced participant also: "Add a third hook in the middle, then remove the bottom-left one", then a second part with saved settings, counting clicks. |
| 5d Fit | "Find out which fit suits your board." | Starts at Fit 8b with a printed lettered piece and a real board; only on-screen text. | None. | Can they get from the piece to a fit word unaided? | Where they hesitate: between two letters, "none fit". |

Tell participants about both traps at the end of the session.

Reading the results follows §5: if the planted pose still gets through, the example hooks are not doing their job
and the pose needs more than a picture; if the mark wins over the first row, the fix is the suggestion itself, not
the table.

## 15. Prototype build notes

- Must really work: turning the part and clicking sides; thumbnails; turn and flip with the example hooks moving;
  pointing at a table column to preview it; slot click to add, move and remove; the red hook and its one-click fix;
  the gap close-up; the Kept / Checked again note after a jump back; Undo; local memory and `Forget my settings`.
  If slot clicks are faked, moment 5c measures the prototype, not the design.
- May be faked: file reading and repair (four fixed models: flat back, near-cube, narrow-topped, planted, plus a
  sample), the real connector geometry, the contents of the downloaded files, the stage timings.
- One window size first (desktop, 1280 wide and up). Phone layout is out of scope for this round.

## 16. Open items

1. Whether the lock plug is in the downloaded file or printed from elsewhere; this changes "Pieces to print", the
   File row and the hang steps.
2. Layout table cells other than the first row, for all five SKADIS options.
3. Multiboard / openGrid: lift-off and swing behaviour of slots on a backing plate, the hanging steps, and which
   slot-fit values Snug, Normal and Loose stand for.
4. The default print position for SKADIS, and whether any hook-strength wording may be used.
5. Whether the fit test piece needs supports (it should, if it carries SKADIS hooks).
6. The two lower use-to-layout mappings in §6.
7. Whether the narrower-hooks offer should also apply to a fit that was tested with a piece printed on its side;
   if the test piece was printed the same way, the test already includes the widening.
8. Accepted file formats, and whether the tool knows a bed size.
9. Wording to check with users: "anti-swing foot", "lock plug", "Snug / Normal / Loose", "hole" versus "slot" for
   the board's openings (this spec says "hole" for the board and "slot" only for the Multiboard / openGrid connector).

## 17. What this spec assumes the product can do

This spec was written without checking the code. Each line below is a capability the flow needs; whether it exists
today has to be checked against the app. The brief's walkthrough of the current app reports the first four as
missing or different.

- A sample model and a non-empty first screen.
- A front "as it hangs" default view with a legend, and outlines in place of a filled mount side.
- A use question, and a layout screen with nothing pre-selected.
- A guided fit test with lettered connectors, and a fit saved per board.
- Size check against the board with a one-click inches fix.
- Side picking with the part turned toward the viewer, thumbnails, and example hooks at the pose confirm.
- Slot-level add, move and remove; detection of a hook over a hollow with a suggested hole.
- The narrow-topped Balanced arrangement (one hook on top, two below).
- A live gap close-up; the 0.1 mm narrower offer tied to the print position.
- A bed preview with support areas, and the position written to the file as shown.
- A step list that keeps later answers after a jump back and reports what was kept; Undo across every choice.
- Remembered board, fit, use and layout kind in local storage; `Forget my settings`.
- An after-download hang guide and a mail link for feedback.
