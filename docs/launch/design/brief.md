# skadify UX design brief

Scope: the whole task of turning a user's 3D model into a part that hangs on a wall-mounting board. This brief
ignores what the app implements today. Facts come only from the research handed to this brief, the on-disk walkthrough
(onboarding-draft-plan.md), the survey (skadis-survey.md) and the screenshots in scratchpad/styles and
scratchpad/collapse. Snippet-only sources are marked **[snippet]**. All processing stays in the browser. Saying so once
and plainly is a trust point. It is not a feature to belabour.

---

## 1. Users and the task

### 1.1 User types

| | Who | Goal | Fears / failure modes | Needs |
|---|---|---|---|---|
| **U1 First-timer, one object** | Owns a board (often a SKADIS from IKEA) and has one thing to hang. Has a printer, often a recent Bambu or Prusa, and uses slicer defaults. Knows no CAD. Says "hook", "the back", "it fits / doesn't fit". "Tolerance", "coupon", "standoff", "tab", "-Y" and "+Z" mean nothing to them. | One print that hangs straight and stays put. | Wasting a long print. The part falls off and breaks or damages what it holds. Scratching or cracking the board. Doing something "wrong" they cannot see. | They trust whatever the tool picks, so a silent default *is* their decision. One question at a time, with the result visible. |
| **U2 Owner of a third-party model they cannot edit** (core audience) | Downloaded an STL or 3MF of a holder with no mount or the wrong mount, often with no STEP file. Today's route is a Boolean union in FreeCAD, Fusion, Blender or Tinkercad. | Add a mount without CAD. | Wrong scale: STL has no units, so a file exported in inches arrives 25.4x too small. A non-manifold mesh or holes. A connector on a curved or cosmetic face. A connector fused into a cavity or lip. | Size shown against the board, repair status in plain words, and connector placement checked against features. |
| **U3 Experienced system builder** | Runs a Multiboard, openGrid or SKADIS wall with dozens of parts. Already knows their fit and has layout opinions. | Speed and repeatability. Set system, fit and layout once and reuse them. | The tool "helpfully" changing something unasked. Re-entering settings. Tours and walls of text. | Remembered settings (stored locally), keyboard and expert paths, direct manipulation, overrides. |
| **U4 Cross-system or migrating user** | Moving from Multiboard (25 mm) to openGrid (28 mm), or mixing systems. | Connectors at the right pitch. | Picking the wrong board gives a silently unusable part. openGrid Lite vs Full depth also matters. | System choice stated in words and pictures ("holes 40 mm apart diagonally", "grid 25 mm", "grid 28 mm"). |
| **U5 Gift or one-off maker without the board** (secondary) | Prints for someone else. | A part that is likely to fit. | Cannot run a fit test. | A conservative default fit, clearly labelled as untested. |

### 1.2 Goals and fears across users (evidence)

- **Lift-out** is the number-one SKADIS complaint (IKEA Hackers; survey). Only a lock or plug stops it. Extra hook rows
  and lower stubs do not, because a lift-and-drop lip releases on an upward lift (survey). 13 of 60 surveyed models
  add locks.
- **Fit** is the second complaint. Hooks too tight ("needed a hammer", "damage their SKADIS boards") or too loose
  (survey). Even calibrated Multiboard printers struggled to seat snaps **[snippet]**. Board hole size may vary between
  IKEA generations **[snippet, unconfirmed]**. The ecosystem answers with test pieces and loose/normal/tight variants.
- **The test piece itself confuses**: "It's to test clearance..... of what exactly?" (Crystal Clearance Tower comments).
- **Wasted long prints**: users ask for a short test print, roughly 12 minutes (Learning Pack comments).
- **Hooks snap at layer lines** when printed upright. "Always print your hooks lying flat on their side" (Snapmaker).
  This conflicts with the part's own best print orientation.
- **Unknown print settings**: users want a plain "supports needed / not needed" verdict.
- **Wrong scale and units**: one user scaled by 2500% instead of 2540% (Prusa forum).
- **Auto-orient is known to be a guess**: slicer users fix it with "Lay on Face" (Bambu wiki **[snippet]**).

### 1.3 Task analysis: decisions in order

| # | Decision | Difficulty | Default | Must the user see / confirm it? |
|---|---|---|---|---|
| D0 | **Which board do I own?** (system + variant: SKADIS; Multiboard 25 mm; openGrid 28 mm, Lite/Full) | Low for experts, medium for first-timers | Last used, stored locally. On first visit, a picture chooser stating hole shape and pitch in words. | **Must show, persistently** (e.g. a header chip). A wrong pitch silently ruins the whole print. Asked first, because it rules out everything else. |
| D1 | **Load the model and confirm its size and units** | Medium (the errors are invisible) | Detect units from the bounding box. | **Must show** real-world size in mm against the board grid drawn behind it. One-click "this was in inches (x25.4)" when the size looks implausible. Repair status in plain words ("had 12 small holes, fixed" / "can't make it solid: export may fail"), never as a console message. |
| D2 | **Which face goes against the board, and which way is up** | Hard; highest consequence for U1 and U2 | Auto-pick (large flat back). | **Must show and explicitly confirm.** Show the part hanging on the board, in plain words ("This side touches the board. This edge is the top."), with 2–3 candidate faces and turn 90° / flip as one-click alternatives. Never show "-Y" or "+Z" to non-experts. When ambiguous, ask instead of picking. |
| D3 | **Connector layout**: how many, which rows and columns, style (top only; top + bottom "balanced"; every row; top hook + anti-swing foot; room for a lock plug) | Hard; a genuine trade-off | Recommended layout with a one-line reason. The survey supports top hooks plus lower support (IKEA-like "B") as the base, with a lock option as the gap to fill. | **Must show on the model** in the connector colour, with the slots used. Consequences in user terms: *Lifts off if pulled up?* (only lock layouts say no); *Swings or tips?*; *Pieces to print / hang*; *How easy to hang*; *Fits the outline?* (a layout that doesn't fit is greyed out with its reason). Show centre of mass only when it matters. Experts: click a slot to add or remove a connector. |
| D4 | **Fit (tightness)** | Medium; can't be judged in the abstract | "Normal" (the system's nominal value), or the user's remembered value per board. | **Must show** as a word (Snug / Normal / Loose), with mm or % in small print for experts. Offer "Not sure? Print a 10-minute fit test first" with a guide to reading the result. At least a "fit not tested" notice before export. |
| D5 | **Print orientation and supports** | Medium–hard; hook strength vs. the part's own needs | Recommend an orientation and explain it. | **Must show** a single plain verdict before export, with a small bed preview, e.g. "Print it lying on its back: no supports needed; hooks are strong this way" / "needs supports under the hooks" / "upright makes hooks weak along the layers: consider separate connectors printed flat". Warn that the slicer may re-orient the 3MF. |
| D6 | **Export** | Low | 3MF. | **Must show** what is in the file (part + n connectors, fused or separate) and a summary of all choices with Change links. |
| D7 | **Hang and feedback** | Optional | — | A short how-to-hang checklist ("slide hooks in at an angle, push down; if it's loose, print plugs / step fit down"). Link to lock plugs if the layout left room for them. Feedback is optional. |

**Safe to default silently (but discoverable):** export format, mesh-repair details, exact connector dimensions,
lock-plug clearance numbers, exact grid alignment offset, file naming.

**Must be surfaced and confirmed:** board system, size and units when doubtful, mount face and up, layout (at least
seen on the model), fit (at least an "untested" notice), and print orientation whenever supports are needed or hooks
would be weak.

---

## 2. Design principles (testable rules)

Each rule is phrased so that a storyboard or build passes or fails it.

**P1. One question per step, with its answer drawn on the model.**
Each step panel asks exactly one plain-language question ("Which side goes against the board?") and shows at most one
sentence of help at the primary level. Every answer changes the 3D view at once, with no Generate button.
*Test:* count questions per step (must be 1) and count steps whose choice has no visible effect on the model (must be 0).
Refs: Structuring forms – one thing per page (GOV.UK); 10 Usability Heuristics (NN/g); MakerWorld PMM feedback thread;
Smashing configurator UX.

**P2. A persistent step list shows where the user is and what was chosen, and every earlier step can be reopened
without losing later choices.**
A hybrid flow: a short stepper with the current step highlighted, completed steps showing their chosen value
("Skadis · back face · 4 hooks, balanced · fit Normal"), and a 3D view always beside it. Never a pure linear wizard,
because face, layout and fit depend on each other.
*Test:* from the download step, change the mount face and return; layout and fit choices survive or are re-derived with
a visible note.
Refs: Wizards (NN/g); Progressive Disclosure (NN/g); Smashing configurator UX.

**P3. Every automatic choice is labelled, explained in one line, and changeable in one click.**
Face, up, units, layout, fit default and print orientation each carry a visible "chosen for you" mark, a one-line
reason ("largest flat face, centre of mass 12 mm from it"), and an adjacent Change control. The automatic result is
expressed as the same control the user would set by hand. Touching it makes it manual, and later steps never re-run
the auto choice over it.
*Test:* list every auto decision. Each must have a label, a reason and a one-click change, and none may change without
user action after being touched.
Refs: Guidelines for Human-AI Interaction (Amershi et al.); Principles of Mixed-Initiative UIs (Horvitz); The Power of
Defaults (NN/g); Adobe Lightroom Auto settings **[snippet]**; Bambu Studio auto orientation **[wiki snippet; forum
thread read]**.

**P4. When a guess is uncertain, ask; when confident, pre-select and show.**
One clear flat back: pre-select it and ask for confirmation. Several candidate faces or an unclear up: stop and
highlight the candidates on the model for the user to choose. Implausible size: ask "mm or inches?" rather than
silently rescaling.
*Test:* on an ambiguous sample (e.g. a cube), the tool asks instead of committing.
Refs: Principles of Mixed-Initiative UIs (Horvitz); Guidelines for Human-AI Interaction (Amershi et al.).

**P5. Pick the mount face by clicking it on the model, from highlighted candidates.**
Candidate faces appear as overlays with the recommendation marked ("click the face that goes against the board").
Choosing the face never changes "up" as a side effect; up is a separate, explicit control (an on-model arrow or "this
side up" marker plus turn/flip buttons). Keyboard and list equivalents exist.
*Test:* picking a different face leaves the up direction unchanged unless the user changes it; the face can be chosen
without a mouse.
Refs: PrusaSlicer Place on Face; PrusaSlicer forum "Placing on face sometimes changes orientation" **[snippet]**; Cura
Lay Flat / Select face **[snippet]**; Direct Manipulation (NN/g).

**P6. The 3D view always distinguishes model, board and connectors, with an on-screen legend.**
Model neutral, board a recognisable muted pegboard with its real slot grid, added connectors one accent colour,
warnings red or hatched, chosen mount face an outline, not a fill that hides the model. The accent colour is not
reused for UI chrome. The default camera is the "as it hangs" front overview at true scale on the board. "From behind
the board" is a labelled secondary view.
*Test:* a first-time viewer, shown one screenshot with the legend, can point to the model, the board and each
connector.
Refs: Signifiers, not affordances (Norman) **[snippet]**; MakerWorld PMM feedback thread; IKEA Kreativ design critique
(Pratt IxD); Gridfinity generators **[snippet]**; The Eyes Have It (Shneiderman).

**P7. Plain words that describe the effect; jargon only as secondary detail.**
"Fit test piece" not "coupon"; "anti-swing foot" not "tab"; "gap from board" not "standoff"; "Snug / Normal / Loose"
not "tolerance %"; "this side touches the board" not "-Y". Technical values appear only in small print or behind
"Adjust…".
*Test:* the primary level contains none of: coupon, tab, standoff, tolerance, ±X/Y/Z, mm² contact.
Refs: 10 Usability Heuristics (NN/g, match the real world); Skadisgen (Snug/Normal/Loose vocabulary); Crystal
Clearance Tower comments.

**P8. Two levels of disclosure, never three.**
Primary: one decision plus its result. Secondary, behind a clearly labelled "Adjust…": hook width, fit in mm/%, gap
from board, row/column picking, offsets.
*Test:* no setting is more than one click behind its step's primary view.
Refs: Progressive Disclosure (NN/g).

**P9. Prevent the costly errors first: wrong board, wrong scale, lift-out, bad fit.**
Board system asked first and always visible. Size checked against the board grid, with a one-click ×25.4 fix. Layouts
state plainly whether the part can be lifted off, and room for a lock plug is offered when the part will be grabbed.
The fit test is offered before download.
*Test:* a model 25.4x too small triggers a blocking question; every layout states "lifts off if pulled up: yes/no";
a first export without a fit test shows the offer.
Refs: 10 Usability Heuristics (NN/g, error prevention); Prusa forum STL miniature thread; IKEA Hackers lock plugs;
Snapmaker pegboard blog; r/Multiboard threads **[snippet]**.

**P10. The fit test is a guided mini-task, not a download link.**
Say what to print (about 10 minutes), how to try it on the user's own board, what each outcome means ("slides in with
a little resistance and doesn't wobble"), and which value to set next. Store the result per board locally. Tie the
advice to connector count ("many connectors: choose Loose").
*Test:* a user who has never seen the piece can go from print to a chosen fit value using only the on-screen text.
Refs: Crystal Clearance Tower comments; Multiboard Learning Pack discussions; Skadisgen / Printables listing
**[listing snippet]**; Skadis Minimal Hooks **[snippet]**.

**P11. Show what the tool is doing, by named stage.**
Every action over about 1 s shows a named stage ("Reading file… Finding flat faces… Adding 4 hooks (2 of 4)…"),
with percent done for long ones. Nothing completes off-screen; when a step finishes on its own, the user's attention
is moved to the result and the next decision.
*Test:* no state change happens without a visible message in the area the user is looking at; no next action sits
below the fold.
Refs: Progress Indicators (NN/g); 10 Usability Heuristics (visibility of status); onboarding walkthrough.

**P12. Review before download, with Change links, including the automatic choices.**
A single summary: board, real size, face + up (thumbnail), layout, fit (and whether tested), print orientation and
supports, what the file contains. Items chosen automatically are marked. The button names its action ("Download 3MF
for printing").
*Test:* every row has Change and returns to the summary afterwards.
Refs: Check answers pattern (GOV.UK); Wizards (NN/g, specific button labels); Smashing configurator UX.

**P13. Print orientation is a plain verdict with its trade-off, and is never changed silently at export.**
State supports and hook strength in one sentence with a bed preview, offer the alternative, and warn that a slicer
auto-orient may undo it.
*Test:* the export step shows one verdict sentence; no orientation change happens at export without the user seeing it.
Refs: Snapmaker pegboard blog; MakerWorld PMM feedback thread; Bambu Studio auto orientation **[snippet]**; MultiConnect
snap listing **[snippet]**.

**P14. No empty screen and no front-loaded tour; help appears on signals, beside the thing it explains.**
The first screen shows the chosen board with an example part, a drop zone saying "Your file stays on this computer",
accepted formats, and "Try a sample model". Help is triggered by signals (implausible scale, centre of mass far from
connectors, overhangs needing supports, first export without a fit test), anchored at the relevant control,
dismissible and recallable. Any tour is skippable and re-openable.
*Test:* the first screen has a working path without a file; no help covers the view or the control it explains.
Refs: Designing Empty States (NN/g); Onboarding Tutorials vs. Contextual Help (NN/g); Onboarding (Apple HIG); Canva
first-use teardown (Supademo); Tinkercad lessons **[snippet]**.

**P15. Remember settings locally and offer expert speed without hiding the novice path.**
Board, fit result and layout preference are remembered in the browser and pre-filled next time. Connectors can be
added, removed or moved by clicking slots. Auto-placed connectors can be removed in one place. Undo covers every
choice.
*Test:* a returning user reaches download on a clear model with no re-entry of board or fit; any choice can be undone.
Refs: Wizards (NN/g, remember previous selections); PrusaSlicer Configuration Wizard; Skadisgen (click to remove
pegs); IKEA kitchen planner / Kreativ critiques **[planner pieces snippet; Kreativ critique read]**; The Eyes Have It
(Shneiderman, history).

---

## 3. Attention moments

Ordered by severity. Each is a point where the user must notice something; everything else is progress feedback.

1. **Implausible scale** (tiny or huge against the board grid). *Block*, with a one-click fix ("looks 25.4x too small,
   was it inches?"). Why: STL carries no units, and a wrong scale wastes the whole print (Prusa forum).
2. **Board system and pitch.** At first use and whenever a model is loaded, the board is visible. Why: a 25 vs 28 mm
   mix-up yields a part that silently doesn't fit (openGrid/Multiboard **[snippet]**; Snapmaker).
3. **Auto-picked mount face and up.** Show the part hanging on the board and require "Yes, this way". Why: the
   walkthrough found users did not notice the question (below the fold), and this decision has the highest
   consequence for U1 and U2.
4. **Layout does not resist lift-out** for a part that will be grabbed or pulled (e.g. a tool holder). Say so in plain
   words and offer the lock layout. Why: the number-one complaint (IKEA Hackers; survey).
5. **Fit untested.** A gentle, persistent, dismissible notice before export, with the 10-minute test. Not a modal.
   Why: the second complaint, and a long print is at stake (Learning Pack; r/Multiboard **[snippet]**).
6. **Print orientation needs supports or makes hooks weak.** One sentence before download, with the alternative. Why:
   hooks snap along layer lines when printed upright (Snapmaker).
7. **Connectors overlap a model feature** (cavity, lip, cosmetic face), or the part is too small for the minimum
   connectors. Shown on the model in the warning colour.
8. **Model could not be made solid.** Say what will and won't work, in plain words.
9. **After download**: what to do next (print the fit test if skipped, how to hang it, lock plugs if room was left).
   Why: the Canva teardown notes the lack of a next step after export as a gap.

---

## 4. Anti-patterns

### 4.1 In the current app (walkthrough and screenshots)

- **Decisions below the fold.** After a drop, the mount-side question and its "Looks right" button sit below the fold
  of the sidebar; after "Looks right" the build finishes on its own and Download is again below the fold (walkthrough).
- **Silent auto-choices.** The first layout card is built and selected on its own (step 4 summary shows "1 of 5 ·
  Two hooks, two tabs"); export orientation defaults to "Auto: as in your file", which here prints hooks standing and
  needs supports. The user is not asked.
- **Axis jargon at the primary level.** "Back: the -Y side · Up: the top (+Z)", "Contact 14,400 mm²", "Back −Y · up +Z"
  in the step summary.
- **Jargon in names.** "Hook + tab", "test coupons", "Lock-plug ready", "stabiliser row", "steadiness 3 of 3".
- **A lift-out claim that conflicts with the evidence.** The "Balanced" card says "the lower part can't be pulled away
  from the board" while the survey finds that lower hooks or stubs do not stop an upward lift-out; only "Lock-plug
  ready" addresses it, and it is the last card.
- **Unclear 3D view.** A solid teal fill covers the whole mount face so the model itself is hard to read; teal is also
  the colour of primary buttons; the board, model sides and slots are all greys; the default is a view from behind
  the board; "Back view / Front view" appear without explanation (walkthrough).
- **Walls of text at export.** Orientation, supports, format, file name, weight disclaimer and fit-test offer are one
  unordered block (walkthrough); the fit test is a bare "Download Skadis hook test coupons" button with no guide.
- **No sample model**: a visitor without a model cannot try the tool (walkthrough).
- **Status off to the side.** A "READY" label in the corner is the only status cue.

### 4.2 In comparable tools

- **Knob panel without consequences** (Skadisgen): fit presets unexplained, no board shown, no lift-out or anti-swing
  options, no fit test, no reason for auto layout; errors point to "Open devtools console".
- **Hidden side effects of a face pick** (PrusaSlicer place-on-face also rotating around Z **[snippet]**).
- **Auto-orient with invisible criteria** (Bambu Studio forum users unsure what auto orient uses).
- **Moving or burying the manual override** (Cura 5.4 users asking how to restore "Select face" **[snippet]**).
- **Silent re-orientation at export** and **an all-white viewer** (MakerWorld Parametric Model Maker thread).
- **Generate-button round trips / server rendering** (MakerWorld PMM users wanting auto refresh; Thingiverse Customizer
  **[snippet]**).
- **Silent auto-additions removed one by one** (IKEA kitchen planner filler panels **[snippet]**).
- **A test piece without instructions** (Crystal Clearance Tower: "of what exactly?").
- **No undo after bulk actions** (IKEA Kreativ critique).
- **Rigid separate tutorial modes** (Tinkercad lessons **[snippet]**) and **front-loaded tours** that are forgotten
  (Onboarding Tutorials vs. Contextual Help, NN/g).

---

## 5. Evaluation rubric for storyboards

Score each criterion 1–5. A storyboard that scores 1 on C1, C2 or C4 fails regardless of total.

| # | Criterion | 1 (poor) | 3 (adequate) | 5 (excellent) |
|---|---|---|---|---|
| C1 | **Automatic choices are visible and correctable** (P3, P4) | Face, layout or orientation applied silently. | Auto choices shown with a Change control, but without a reason or "chosen for you" mark. | Every auto choice is labelled, has a one-line reason and one-click change; ambiguous cases ask instead. |
| C2 | **Costly errors prevented** (P9, §3 items 1–2) | No scale check; board not visible after setup. | Scale warning present but text-only; board shown once. | Size drawn against the real board grid with one-click ×25.4; board chip always visible; asked first. |
| C3 | **Mount face and up confirmed in the hanging pose** (P5) | Axis labels; no explicit confirm. | Face highlighted with a confirm, but up changes with the face or the view is from behind. | Part shown hanging on the board, candidates clickable, up a separate control, plain words, explicit "Yes, this way". |
| C4 | **3D view legibility** (P6) | Model, board and connectors hard to tell apart; no legend. | Distinct colours but no legend, or the mount-face fill hides the model. | Legend on screen; model, board, connectors, warnings distinct; front "as it hangs" overview at true scale by default. |
| C5 | **Layout trade-offs in user terms** (D3, P9) | Layout names only, or engineering ratings. | Consequences stated, but lift-out not addressed or lock option buried. | Each option states lifts-off / swings / pieces / ease / fits, drawn on the model; lock offered when the part will be pulled; non-fitting options greyed with reason. |
| C6 | **Fit handled as a guided decision** (P10, D4) | A % field or a bare test download. | Snug/Normal/Loose words plus a test-piece offer, but no guide to reading it. | Untested notice, 10-minute test with how-to-try and what-each-result-means, value remembered per board. |
| C7 | **Flow and orientation in the task** (P1, P2, P11) | Long sidebar, decisions below the fold, things finish off-screen. | Step list with current step, but several questions per step or lost choices when going back. | One question per step, chosen values in the step list, any step reopenable, named progress stages, attention moved to each new decision. |
| C8 | **Plain language and minimal text** (P7, P8) | Jargon and walls of text at the primary level. | Mostly plain, some jargon or multi-paragraph steps. | One sentence per step, effect-named terms, technical values only behind "Adjust…". |
| C9 | **Print orientation and export review** (P12, P13) | Orientation changed silently; download without summary. | Verdict sentence present but no summary, or summary without Change links. | Plain verdict with bed preview and alternative; check-answers summary marking auto choices; action-named download; next steps after download. |
| C10 | **First run and return visits** (P14, P15) | Empty screen, front-loaded tour, settings re-asked each time. | Sample model or remembered settings, not both; help not anchored. | No empty state (sample + example on board), signal-triggered anchored help, remembered board/fit, undo, expert slot editing. |

---

## 6. References

Snippet-only means the content was seen only in search-result text; the page itself was not read.

| Title | URL | How verified |
|---|---|---|
| Wizards: Definition and Design Recommendations (NN/g) | https://www.nngroup.com/articles/wizards/ | fetched and read |
| Progressive Disclosure (NN/g) | https://www.nngroup.com/articles/progressive-disclosure/ | fetched and read |
| 10 Usability Heuristics for User Interface Design (NN/g) | https://www.nngroup.com/articles/ten-usability-heuristics/ | fetched and read |
| The Power of Defaults (NN/g) | https://www.nngroup.com/articles/the-power-of-defaults/ | fetched and read |
| Principles of Mixed-Initiative User Interfaces (Horvitz, CHI 1999) | https://erichorvitz.com/chi99horvitz.pdf | fetched and read (PDF pages 1–3) |
| Guidelines for Human-AI Interaction (Amershi et al., CHI 2019) | https://www.microsoft.com/en-us/research/blog/guidelines-for-human-ai-interaction-design/ | blog listing of the 18 guidelines fetched and read; full paper not read |
| The Eyes Have It (Shneiderman, 1996) | https://www.cs.umd.edu/~ben/papers/Shneiderman1996eyes.pdf | fetched and read (PDF pages 1–2) |
| Direct Manipulation: Definition (NN/g) | https://www.nngroup.com/articles/direct-manipulation/ | fetched and read |
| Signifiers, not affordances (Norman, 2008) | https://jnd.org/signifiers-not-affordances/ | **snippet only** (incl. DOET feedback/mapping summaries) |
| Structuring forms – one thing per page (GOV.UK Service Manual) | https://www.gov.uk/service-manual/design/form-structure | fetched and read |
| Check answers pattern (GOV.UK Design System) | https://design-system.service.gov.uk/patterns/check-answers/ | fetched and read |
| Onboarding (Apple HIG) | https://developer.apple.com/design/human-interface-guidelines/onboarding | read via the HIG JSON data endpoint |
| Onboarding Tutorials vs. Contextual Help (NN/g) | https://www.nngroup.com/articles/onboarding-tutorials/ | fetched and read |
| Designing Empty States in Complex Applications (NN/g) | https://www.nngroup.com/articles/empty-state-interface-design/ | fetched and read |
| Progress Indicators Make a Slow System Less Insufferable (NN/g) | https://www.nngroup.com/articles/progress-indicators/ | fetched and read |
| Skadisgen – SKADIS Peg Generator | https://skadisgen.com | UI text fetched and read; Printables listing (fit presets) **snippet only** (403) |
| PrusaSlicer Help: Place on Face tool | https://help.prusa3d.com/article/place-on-face-tool_1781 | fetched and read |
| PrusaSlicer forum: Placing on face sometimes changes orientation | https://forum.prusa3d.com/forum/prusaslicer/placing-on-face-sometimes-changes-orientation?language=en | **snippet only** |
| Bambu Studio wiki: Auto orientation (+ forum threads) | https://wiki.bambulab.com/en/software/bambu-studio/auto-orientation | wiki **snippet only** (402); forum thread 30335 fetched and read; other threads snippet only |
| Cura Lay Flat / Select face to align to the build plate | https://www.ucreatestudio.is.ed.ac.uk/node/593 | **snippet only** |
| PrusaSlicer Help: Configuration Wizard | https://help.prusa3d.com/article/configuration-wizard_1754 | fetched and read |
| MakerWorld Parametric Model Maker: Review and Feedback (Bambu forum) | https://forum.bambulab.com/t/parametric-model-maker-review-and-feedback/75758 | page 1 fetched and read; All3DP review snippet only |
| Thingiverse Customizer tutorial / reliability (All3DP, Dr-Lex, Hackaday, ModelRift) | https://all3dp.com/2/thingiverse-customizer-tutorial/ | **snippet only** |
| Gridfinity generators | https://gridfinitygenerator.com/changelog | **snippet only** |
| openGrid / Multiboard generators on MakerWorld | https://makerworld.com/models/1680432 | **snippet only** |
| Designing A Perfect Configurator UX (Smashing Magazine, 2018) | https://www.smashingmagazine.com/2018/02/designing-a-perfect-responsive-configurator/ | fetched and read (first ~100k characters) |
| Canva first-use flow teardown (Supademo) | https://supademo.com/user-flow-examples/canva | fetched and read (one analyst's view) |
| Adobe Lightroom: Apply Auto settings + Auto Tone thread | https://helpx.adobe.com/lightroom/mobile/adjust-light-and-color/apply-auto-settings.html | **snippet only** (403) |
| IKEA Kreativ design critique (Pratt IxD) + IKEA kitchen planner press | https://ixd.prattsi.org/2024/02/design-critique-ikea-kreativ-ios-app/ | Pratt critique fetched and read; kitchen planner pieces **snippet only** |
| Tinkercad built-in lessons | https://all3dp.com/2/best-tinkercad-tutorial/ | **snippet only** |
| 2 ways to stop SKÅDIS hooks falling out of the slots (IKEA Hackers) | https://ikeahackers.net/2021/07/skadis-hooks-fixed.html | fetched and read |
| Crystal Clearance Tower & Tolerance Card (MultiBuild, Thangs) | https://thangs.com/designer/MultiBuild/3d-model/Crystal%20Clearance%20Tower%20%26%20Tolerance%20Card-362850 | fetched and read |
| Multiboard Learning Pack discussions (Thangs) | https://thangs.com/designer/MultiBuild/3d-model/Multiboard%20Learning%20Pack-977393/discussions | fetched and read |
| .STL file becomes miniature size upon import (Prusa forum) | https://community.prusa3d.com/forum/original-prusa-i3-mk3s-mk3-hardware-firmware-and-software-help/.stl-file-becomes-miniature-size-upon-import-prusacontrol-or-slic3r | fetched and read |
| 3D Printed Pegboard Accessories (Snapmaker blog) | https://www.snapmaker.com/blog/3d-printed-pegboard-accessories/ | fetched and read |
| r/Multiboard: Struggling with tolerances | https://axebps-redlib.hf.space/r/Multiboard/comments/1ihx9aa/struggling_with_tolerances/mb1726u/?context=3 | **snippet only** |
| r/Multiboard: What am I doing wrong, first Multiboard project | https://axebps-redlib.hf.space/r/Multiboard/comments/1k10n51/what_am_i_doing_wrong_first_multiboard_project | **snippet only** |
| Flush Multiconnect – generic multiboard connector (MakerWorld) | https://makerworld.com/en/models/1026736-flush-multiconnect-generic-multiboard-connector | **snippet only** |
| Skadis universal mount – mounting lug (Printables) | https://www.printables.com/model/1590529-skadis-universal-mount-mounting-lug-for-your-own-o | **snippet only** |
| MultiConnect snap listing (MakerWorld 1307474) | https://makerworld.com/en/models/1307474 | **snippet only** |
| Skadis Minimal Hooks (MakerWorld) + hole-size reports | https://makerworld.com/en/models/748932-skadis-minimal-hooks | **snippet only** |
| skadify first-time-user walkthrough (onboarding-draft-plan.md) | file:///tmp/claude-0/s/819531289747/scratchpad/onboarding-draft-plan.md | local file read |
| skadify Skadis market survey (skadis-survey.md) | file:///tmp/claude-0/s/819531289747/scratchpad/skadis-survey.md | local file read; the survey itself is built on search snippets |
| Current-app screenshots | /tmp/claude-0/s/819531289747/scratchpad/styles/, /tmp/claude-0/s/819531289747/scratchpad/collapse/ | viewed (mount step, layout cards, export step) |

Not used: ISO 9241-210:2019 (iso.org returned 403; only its principle headings were seen in a snippet: design from an
explicit understanding of users and tasks, involving users, evaluation-driven, iterative). Material Design 3 pages
did not render.
