# B3b: Hook editing

Read `COMMON.md` first. Size: L. Needs B3a. The edit engine and the undo history are already on the branch.

## Goal

After picking a layout, the user can add, move and remove any hook by tapping the board, or by using a list. A hook that would not be attached turns red and blocks the download until it is fixed. Every edit can be undone. This is owner decision 4 and is never dropped without the owner being told first.

Design: combined-spec §7b; fable-review §2 changes 4, 8 and 10; review §3 B3b.

## Read before planning

- `src/placement/edit.ts`: `addItem`, `moveItem`, `removeItem`, `removeAll`, `siteNear`, `afterRerun`. You call these; you never edit them.
- `src/placement/check.ts` and the worker op `place.check`: the status per item, the placement issues, and `nearestGood`.
- `src/app/history.ts`: read its header. The history is the single writer of the user's choices. One `apply` per user action; a bulk action is one undo step; `clear()` on every model change. Its wiring rules are also in DESIGN's decision log.
- `src/app/layoutFacts.ts`: the summary rows read the same functions as B3a's table.

## Scope

- The view: front as it hangs, the part outlined so the hooks show at full orange, not pale through a see-through part. It zooms to the part plus one hole of margin.
- Tap an empty hole under the part to add a hook. Tap a hook to select it, then `Move` (and tap a hole) or `Remove`.
- A hook list in the panel, with `Move` and `Remove` on each, is the keyboard and screen-reader equivalent of the canvas. Each entry names its place: `Hook 1: row 1 (top), hole 2`.
- A hook placed or moved by hand is the user's. The tool never moves it again.
- After each edit, `place.check` runs and the summary rows update.
- A red hook: hatched red, with its reason attached to it, and the fix buttons. The primary button is disabled while any hook is red.
- `Remove all` is one undo step.
- Undo and redo for every edit, through `history.ts`. Undo appears only where it works: on this screen.
- The red state is written to the store so Review can block the download.
- Holes and hooks have a hit area of at least 44×44 px on the phone project.
- Multiboard and openGrid: the same screen with slots, and the words `slot` and `backing plate`.

## Copy

- Heading: `Top and bottom hooks · You chose`. After a hand edit: `Top and bottom hooks, edited · You chose`.
- Hint, Skadis: `Click an empty hole to add a hook. Click a hook to move or remove it.`
- Hint, slot boards: `Click an empty hole to add a slot. Click a slot to move or remove it.`
- `Tap` in place of `Click` on coarse pointers.
- On a selected hook: `Move` · `Remove this hook`
- Buttons: `Remove all added hooks` · `Compare the options again` · primary `These hooks are right`
- Over a hollow: `This hook sits over a hollow in the back. It would not be attached to the part there.`
- The fix: `Move it to the nearest good hole`, and `Remove this hook`.
- Primary while a hook is red: `Fix the red hook first`
- No hooks left: `With no hooks the part cannot hang. Add at least one.`
- Lock room lost: `There is no longer room for a lock plug above this hook. The part can lift off again.` with `Undo`.
- Undo button: the label from `historyLabel`.

Write one plain sentence for each other status `check.ts` can return (off the part, at the edge, below the bed, overlapping, off the row, no room to lift), in the same voice as the hollow line, and list them in your report for the lead to review.

## Files

`src/ui/steps/HooksEdit.tsx`, new `src/viewer/holeLayer.ts`, `src/app/copy/hooks.ts` (your own block), the hooks css, the Hooks region of `src/app/controller.ts`, `e2e/hooks-edit.spec.ts`, `e2e/flowA/hooks.ts` (your own block).

## Acceptance

- E2E, both projects: add by tap, move, remove, and undo each; `Remove all` undoes in one step; a hook over a hollow turns red, disables the primary, and the fix clears it; the summary rows change when the lower hooks go; the same journey works from the list with the keyboard alone.
- Phone project: every hole and hook target is at least 44 px, and the page does not scroll sideways.
- A hand-placed hook is still where the user put it after a re-layout that keeps the side.
- Flow A adds: add, move, remove, undo, then download.

## May slip

1. The one-click nearest-hole fix. Without it a red hook has `Remove this hook` only.

## Screenshots

The edit screen after a pick; a hook selected; a red hook with its message; no hooks left; the list with keyboard focus; Multiboard slots; the phone view zoomed to the part.
