# B2: Side and Hangs

Read `COMMON.md` first. Size: M–L. Needs L1.

## Goal

Two steps replace today's single mount step. In **Side** the user picks which side goes against the board. In **Hangs** the user confirms the pose, seeing example connectors where the part would hold on. An upside-down part must look wrong before the user confirms.

Design: combined-spec §4 and §5; fable-review §2 changes 1, 7, 8 and 10; review §3 B2.

## Scope

**Side**
- The view shows the part turned so its flat sides face the viewer. Candidate sides are outlined, never filled: the teal fill in `viewer/mountLayer.ts` goes.
- The panel lists the same candidates. Arrow keys move through the list, Enter selects. Clicking a side on the part selects it too. Dragging turns the part and never selects.
- Picking a side never changes which edge is up.
- Confident case: the best candidate has a thick outline, is selected, and carries the mark.
- Unsure case (a cube, several equal sides): nothing is selected and there is no mark.
- No flat side: the error below. The product cannot add a flat back.
- This step is never skipped and never remembered.

**Hangs**
- Camera: front, as it hangs, at true scale on the board. You own the camera work in `Viewer.ts`.
- Example connectors are drawn dashed where they would go, from the top-only search: hooks on Skadis; the dashed backing plate with its slots on Multiboard and openGrid.
- One set of turn buttons, in the panel. No draggable TOP arrow, no buttons beside the part.
- Turn and flip act at once and the example connectors move to the new top edge.
- `Yes, this way` is the only way forward. The pose is never accepted silently.
- Too-small error, fed by the search's `too-small` failure.

## Copy

Side:
- Question: `Which side goes against the board?`
- Mark, confident: `Suggested: it is the largest flat side.`
- Unsure: `I can't tell which is the back. Click the side that goes against the board.` (`Tap` on coarse pointers.)
- No flat side: `skadify needs a flat side to attach to, and this part has none.` Button `Choose another file`.
- Primary: `Use this side`, disabled until a side is selected.
- Hint: `Drag to turn the part. Click a side, or pick one from the list.`

Hangs:
- Question: `Is this how it should hang?`
- Help, Skadis: `This side touches the board. The arrow is the top. The dashed hooks show where it will hold on.`
- Help, Multiboard and openGrid: `This side touches the board. The arrow is the top. The dashed plate shows where it will hold on.`
- Pose reason: never `the opening faces up` (the engine does not compute it). Use `Chosen for you: as it stands in your file.` In the unsure case, no mark, and `Turn it until the arrow points to the top.`
- Buttons: `Turn left` · `Turn right` · `Flip upside down`
- Legend entry, in place of a label on the hooks: `Dashed: example only`
- Primary: `Yes, this way`
- Step value after confirming: `Hangs · You confirmed`. After a turn or flip: `You chose`.
- Too small: `This part is too small to hold on this way. Turn it, or pick another side.` Button `Back to Side`.

## Files

`src/ui/steps/SideStep.tsx`, `src/ui/steps/HangsStep.tsx`, `src/app/copy/side.ts`, `src/app/copy/hangs.ts`, their css, `src/viewer/mountLayer.ts`, `src/viewer/connectorLayer.ts`, `src/viewer/Viewer.ts`, the Side and Hangs regions of `src/app/controller.ts`, `e2e/side.spec.ts`, `e2e/hangs.spec.ts`, `e2e/flowA/side.ts`, `e2e/flowA/hangs.ts`.

## Acceptance

- E2E, both projects: picking a side never changes the top; flip moves the example connectors; a cube preselects nothing; the too-small error shows and `Back to Side` works; on Multiboard the dashed plate shows and the copy says no `hook`.
- The side list works by keyboard alone.
- The example search must not make turning feel slow: a turn shows its connectors within about half a second on the sample bin. If it cannot, show the pose at once and draw the connectors when they arrive.
- Flow A adds: pick a side from the list, flip, confirm.

## May slip (say so in your report)

1. Side thumbnails under the view.
2. The "from the side" inset.

Neither is built unless everything above is done and green.

## Screenshots

Side confident; Side unsure (cube); Hangs on Skadis with example hooks; Hangs flipped; Hangs on Multiboard; the too-small error.
