# B3a: Use and compare

Read `COMMON.md` first. Size: M. Needs L1. The layout facts and filament code is already on the branch.

## Goal

**Use** asks how the part will be used; the answer sets one `Suggested` mark and nothing else. **Hooks, compare** shows every layout as a finished version of the user's own part, with the same rows in the same order, and nothing preselected. The row `Lifts off if pulled up?` comes first and is set in heavier type.

Design: combined-spec §6 and §7a; fable-review §2 changes 1, 2, 3, 4 and 8; review §3 B3a.

## Scope

**Use**
- Three answers and a skip link. Nothing selected on a first visit.
- On a return visit the stored answer is selected and marked `Remembered`. The step still waits for its primary (owner decision 17).
- The step is skipped on Multiboard and openGrid.
- The answer is stored through `src/app/settings.ts`.

**Compare**
- Desktop: one table, row labels in the first column, one column per layout.
- Phone: swipeable cards, one layout per card with the same rows. The card in view is the one previewed on the model.
- Every cell comes from `layoutFacts` / `styleFacts` in `src/app/layoutFacts.ts` and `filamentText` in `src/build/filament.ts`. No cell is static copy per style. The summary B3b shows later reads the same functions.
- The suggested column comes first. Columns that do not fit move to the end, greyed, with their reason and no button.
- Nothing is selected and no column is highlighted on a first visit. There is no Continue button: the only way forward is `Pick this one`.
- A preview per layout: focusing or picking a column draws that layout on the model, labelled `Preview`.
- Only one layout fits: the table collapses to that column, and the others are listed below with their reasons.
- Multiboard and openGrid: a single column, `Slots on a backing plate`, with the same rows.
- The lock column shows the free height and the lock-plug link.

## Copy

Use:
- Question: `How will you use it?`
- Help: `Your answer decides which way of holding on skadify suggests. It hides nothing.`
- Answers: `I pull things out of it often` · `Things sit in it; I rarely pull at it` · `It's light and I move it around`
- Skip: `Not sure: show me all the options`. Step value when skipped: `Not said`.

| Answer | Suggested layout | Reason with the mark |
|---|---|---|
| Pulled often | Room for a lock plug | `you pull things out, and only a lock plug stops it lifting off` |
| Rarely pulled | Top and bottom hooks | `steady; it still lifts off if pulled straight up` |
| Light, moved around | Top hooks only | `quickest to hang and take off; it can swing` |
| Skipped | no mark | |

Compare:
- Question: `How should it hold on?`
- Help: `These are finished versions of your part. Pick one; you can still move every hook.`
- Layout names: `Top hooks only` · `Top and bottom hooks` · `Hooks in every row` · `Hook and anti-swing foot` · `Room for a lock plug`
- Rows, in this order: `Lifts off if pulled up?` · `Swings or tips?` · `Added filament` · `Pieces to print` · `Fits your part?` (the labels are `FACT_LABELS`). There is no "Hanging it" row.
- Lock column, first row: `No, once a lock plug is in`.
- Under the lock column: the free height line from `lockHeightLine`, then the anchor `Lock plugs that fit (MakerWorld, opens in a new tab)` to `https://makerworld.com/en/models/92747`, then `skadify has not test-printed these plugs.`
- Pieces, lock: `1, plus lock plugs you print separately`
- Filament: `about 3 g`, small print `PLA, connectors only`. No print time anywhere.
- Slot boards: lifts off `Yes: it slides up off the snaps`; swings `Can turn on one snap` with one slot, `Steady` with two or more; pieces `1, plus Multiconnect snaps for your board (skadify does not make them)`.
- Narrow-topped part: `Your part is narrow at the top: one hook on top, two wider apart below.`
- Under the table, once: `Every version needs supports when printed. More on that at Print.` (Skadis only.)
- Column button: `Pick this one`
- Greyed column: `Not built:` and the reason from the facts.

Where the facts module already holds one of these strings, use the module's. If the two differ, keep the module's and report the difference.

## Files

`src/ui/steps/UseStep.tsx`, `src/ui/steps/HooksCompare.tsx`, `src/app/copy/use.ts`, `src/app/copy/hooks.ts`, their css, the Use and Hooks regions of `src/app/controller.ts`, `e2e/use.spec.ts`, `e2e/hooks-compare.spec.ts`, `e2e/flowA/use.ts`, `e2e/flowA/hooks.ts`.

B3b adds `HooksEdit.tsx` after you and shares `copy/hooks.ts`, the css and `e2e/flowA/hooks.ts`. Keep your part of each in one block so its additions do not collide.

## Acceptance

- E2E, both projects: there is no way forward without a pick; the lock column shows the height and an anchor with `rel="noreferrer noopener"`; the main frame never leaves the origin; Use is absent on Multiboard and the step list shows eight steps; on the phone project the table is cards and the page does not scroll sideways.
- The table and the facts functions agree: a unit or e2e check that a cell equals the function's output for the built layout.
- Previews for five layouts cost worker time. Build them one after another, show each as it arrives, and never block the table on them.
- Flow A adds: answer Use, preview two options, pick one.

## May slip

1. Hover preview on desktop. Focus and pick still preview.

## Screenshots

Use, first visit; compare on Skadis with nothing picked; compare with a suggestion; the lock column with its link; a greyed column; the single column on Multiboard; the phone cards.
