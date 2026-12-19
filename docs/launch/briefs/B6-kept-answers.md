# B6: Kept answers when going back

Read `COMMON.md` first. Size: M, medium risk. Needs B3a; lands with B3b.

## Goal

Today a change to an earlier answer clears everything after it. With Review's `Change` links and hand-placed hooks, that silently destroys the user's work. After this landing a change of side, top or board keeps the later answers, checks them again, and says what happened.

Design: combined-spec §11; fable-review §2 change 9; review §3 B6.

## Scope

- A change of side, top or board keeps: use, layout kind, fit and print position. Then the layout runs again.
- A change of board brings that board's own saved fit, or untested.
- If the layout kind no longer fits the part, Hooks gets the red dot and its reason in the step list, and the flow stops there on the way back.
- Hand-placed hooks are removed by a change of side, top or board, and the note says so. Keeping the ones that still land is later work; do not build it.
- A note sits beside the control the user used and on each affected review row. It names what was kept and what was checked again.
- `Undo this change` restores the earlier state in one step, hand-placed hooks included. The change and the removal of the hooks are one `apply` in `history.ts`, so one undo reverses both.
- What is kept and what breaks is decided by a pure function in `flow.ts`, with unit tests.

## Copy

- After a change of side: `Hooks moved to the new back. Kept: Top and bottom hooks, Loose fit, print position.` `Undo this change`
- After a turn or flip: `Turned over; hooks moved to match. Kept: your layout and fit.`
- After a change of board: `Hooks replaced by slots for Multiboard. Kept: side and top. Fit: not tested on this board.`
- Hand-placed hooks removed: `Your hand-placed hooks were removed because the side changed.` (`because the top changed.` / `because the board changed.`)
- A layout that no longer fits, in the step list: `Hooks: Hooks in every row no longer fits; the part now covers 2 rows`

The kept items are named from the user's real choices, never from fixed text.

## Files

`src/app/controller.ts` (reframe and setChoice; the one landing allowed outside a single step's region, so keep the change small and say exactly what you touched), `src/app/flow.ts`, a note component `src/ui/KeptNote.tsx` with its css, `src/app/copy/kept.ts`, unit tests, `e2e/kept.spec.ts`, `e2e/flowA/kept.ts`.

## Acceptance

- Unit tests: each kept case and each broken case, for side, top and board.
- E2E, both projects: from Review, change the side and return; layout kind, fit and print position survive and the note lists them; hand-placed hooks are removed with the note, and `Undo this change` brings them back; a layout that no longer fits stops the flow at Hooks with its reason.
- Flow A adds: change the side from Review, undo the change.

## May slip

Nothing. If this cannot land, B3b's hand editing is not safe to ship: stop and report at once, so the owner can be told.

## Screenshots

The note after a side change; the note with hooks removed; the red dot on Hooks with its reason; the note on a review row.
