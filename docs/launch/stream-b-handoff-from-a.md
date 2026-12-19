# Handoff from stream A to stream B

Notes from the engine stream (stream A) to the screens stream (stream B). Stream B's own status stays in
`docs/launch/stream-b-status.md` on `rv-ui`; this file is for what stream A asks of it.

## `e2e:perf` READY mark (release preparation, 2026-12-18)

**Request:** before `npm run e2e:perf` can join the gates (TODO L10), `timed` in `e2e/perf.spec.ts` must mark READY
even when a `WORKING:` label and READY land in one MutationObserver batch before the canvas's upload count changes:
today it marks READY only once another mark exists, so that order waits out the 120 s poll. The spec walks the app's
steps and imports `e2e/helpers.ts`, so it is stream B's; stream A has not edited it. One way: observe with
`characterDataOldValue: true` and read each record's `oldValue` (and removed text nodes for `childList` records), so a
label replaced within the batch still counts as a mark. Stream A adds `npm run e2e:perf` to the gates once the fix is in
and two runs after `npm run e2e` pass.

## Not-solid notice (release preparation, 2026-12-18)

Stream A changed the not-solid texts outside the reserved files: Review's attention line (`BUILD_FAILURE['not-solid']`)
and the engine's message no longer promise "a download with the connectors as separate pieces … in a later version";
they say "Close the gaps in the program that made it, then load it again." `ERROR_TEXT`'s not-solid and boolean-failed
actions lost "Export it as a 3MF with separate parts" (LAUNCH-PLAN §2 item 6).

What the build does today (`src/build/apply.ts`): with one included body that is not solid, every build is refused, so
there is no download in either format. With several bodies, connectors go only to the solid bodies, a body with gaps is
written as it is (3MF or STL) and the Review verdict says so; a connector that lands only on a body with gaps refuses
the build.

**Request:** `MODEL_NOT_SOLID` in `src/app/copy/model.ts` ("You can go on, but skadify cannot make the download for it
yet.") is wrong for the several-body case, where the download is made, and "yet" promises a later version. Suggested,
split on whether the open body is the only included one:
- one body: "This model has gaps skadify can’t close, so connectors can’t be joined to it and there is no download."
- several: "A body with gaps gets no connectors and is written as it is. Connectors go on the closed bodies."
It is asserted in `test/unit/review.test.ts` (line 206), `e2e/model.spec.ts` (lines 131, 507) and
`e2e/journey-stl.spec.ts` (line 499). The comment at `e2e/journey-stl.spec.ts` line 484 ("L5c brings separate parts")
goes with it.

## Merge of `rv-ui` 6ea4ac5 held (2026-12-17, about 23:30 UTC)

Stream A tried merging `rv-ui` at `6ea4ac5` into the integration branch at `7ec3d00`. The merge itself is clean, with no
conflicts, but stream A did not commit it because two gates fail:

- **typecheck (from the merge):** the summary fixtures in `test/unit/hookEdit.test.ts` (line 37),
  `test/unit/print.test.ts` (line 7) and `test/unit/review.test.ts` (line 33) lack the new required
  `orientation.widthAt`. Add `widthAt: { original: 4.6, 'on-side': 4.2, 'as-hung': 4.6 }`, as in
  `test/unit/controller.test.ts`. These fail only once the integration branch from `5c43ccc` is in.
- **e2e, phone, on `rv-ui` alone:** three tests in `e2e/kept.spec.ts` (lines 63, 119, 193) time out at 30 s. The
  `[phone]` project's `getByTestId('fit-word-loose').check()` never clicks: "`<span>Loose</span>` intercepts pointer
  events". They fail the same way on `6ea4ac5` built by itself, so the merge did not cause them.

Once these pass on `rv-ui` with the integration branch merged in, stream A merges `rv-ui` back.

`SUPPORT_MARGIN` 0.4 is now confirmed by print: on supports E 4.2 and F 4.1 "both … go in clean" (owner). It is no
longer provisional, and TODO F1 is closed. The decision log still says eight tips; stream A corrects it after the merge.

## Requests from stream A (engine batch, 2026-12-17 22:25 UTC)

Owner decisions 32 and 33 (`docs/launch/design/owner-decisions.md`): hooks printed on supports are built 0.4 mm
narrower (4.6 → 4.2), said beside the orientation control when the width changes, not on Print's way out; a user's
Skadis test-piece download is A to C.

### New exports

- `src/geom/tolerances.ts`: `SUPPORT_MARGIN = 0.4`. `WIDTH_MARGIN` is still `0.1`, marked `@deprecated`: it is the
  opt-in "Make hooks 0.1 mm narrower". It was not flipped to 0.4, because that would show the print-time offer the owner
  rejected, at 0.4, and fail `e2e/journey-stl.spec.ts` before you wire the new margin.
- `src/build/margin.ts`: `supportMargin(def: ConnectorDef, frame: Frame, o: Orientation): number`. Returns
  `SUPPORT_MARGIN` when `supportsWiden(def, frame, o)` is true, else 0. It is always 0 for `printRule: 'any'` (the
  Multiconnect slot). It is pure, with no manifold, so main can call it before a build.
- `src/build/apply.ts`:
  - `BuildRequest.orientation?: Orientation`. This is the resolved orientation the build is for, never Auto. When it is
    given, `margin` must equal `supportMargin(def, mount.frame, orientation)`, or the build is refused (`internal`).
  - `OrientationAdvice.widthAt: Record<'original' | 'on-side' | 'as-hung', number | null>`. It is the width a build *for*
    that orientation gets: `width − supportMargin(o)`, so 4.2 on its side and 4.6 as hung at the default. It is not the
    shown build's mesh width, which is still `width − widthMargin`.
  - The margin guard accepts 0, `SUPPORT_MARGIN` or the deprecated `WIDTH_MARGIN`.
- `src/workers/session.ts` (`export.encode`): when `build.orientation` is given, the export orientation (Auto resolved)
  must equal it, or the encode is refused. So Download must send the orientation the shown build was made for, and an
  orientation change rebuilds before Download.
- `src/build/couponLetters.ts` is data only and imports no manifold. It holds `COUPON_LETTERS`, `CouponMark`,
  `markLabel`, and `USER_SKADIS_PIECES = ['A', 'B', 'C']`. All of them are re-exported from `src/build/coupon.ts`, so
  existing imports keep working.
- `src/build/coupon.ts`: `CouponRequest.pieces?: readonly string[]` (letters). Only those pieces are built, in the set's
  order, each named as in the full set. When it is absent, all eight are built, so nothing changes for the current
  screens. An empty list, or a letter the set does not have, is refused.

### What changes on screen

Nothing yet. Every number and claim a screen shows today is unchanged:
- `WIDTH_MARGIN` is still 0.1.
- The fit-test download is still all eight pieces.
- The tips list is unchanged.

The changes below appear only when you wire them.

One fixture shape changed: `BuildSummary.orientation` now carries `widthAt`. The fixtures in
`test/unit/controller.test.ts` (line 65) and `test/unit/store.test.ts` (line 15) gained
`widthAt: { original: 4.6, 'on-side': 4.2, 'as-hung': 4.6 }`. Expect a one-line conflict there in your merge.

### Wiring asks (queued as SB1 in `TODO.md`)

1. **Margin from the orientation.** Send `margin: supportMargin(def, mount.frame, resolved)` with
   `orientation: resolved`, in place of `narrowerFor(placement, narrower)`.
   - For Auto: build, read `summary.orientation.auto`, and build again with that orientation when
     `widthAt[auto] !== width − widthMargin` (both sides subtract the same constants, so this is exact; round for
     display, since `widthAt['on-side']` is 4.199999…).
2. **The notice, at the modification and nowhere else.** Say it beside the orientation control at the moment the width
   changes, for example "Hooks now 4.2 mm (from 4.6)" or "Hooks back to 4.6 mm". Take the numbers from
   `orientation.widthAt` and `orientation.width`, never from literals. Do not say it on the Print step's way out.
3. **Remove the 0.1 opt-in.** Remove "Make hooks 0.1 mm narrower" (`setNarrower`, `narrowerFor`, `widthNote`'s offer,
   `PrintStep`'s import of `WIDTH_MARGIN`, the comments in `store.ts`, and `changeNarrower`'s "(chosen in Print)" in
   `src/app/copy/spacing.ts`, which is wrong for a width the orientation sets). Then tell stream A, and `WIDTH_MARGIN` goes too.
   These reserved files assert the 0.1 texts and change with it:
   - `e2e/journey-stl.spec.ts` lines 425–439
   - `e2e/flowA/print.ts` lines 1–12
   - `test/unit/strings.test.ts` (`widthNote`)
   - `test/unit/multiconnect.test.ts` (`narrowerFor`)
4. **The fit-test download holds A to C.** Pass `pieces: USER_SKADIS_PIECES` for Skadis, and update its copy:
   - `src/app/copy/fittest.ts` says "Eight test pieces" and "the Export step offers hooks 0.1 mm narrower (E)".
   - `e2e/flowA/board.ts` lists all eight names.
   - The Multiconnect sets are A to C already.
5. **The tips change** (owner: "remove the print screen version of the tip. Once is enough").
   - Drop the `print-on-side` entry from `src/app/copy/tips.ts`. The file is stream A's, but its removal breaks your
     `e2e/flowA/print.ts`, which asserts that the first tip is `print-on-side` and that five Next clicks reach
     `lock-plug`. So the tip was not removed in this batch.
   - Make the removal together with your `print.ts` edit, and update `test/unit/tips.test.ts` to seven hook tips and
     five sources. Or tell stream A and it lands the removal right after your edit.
   - The lock-plug tip stays.
