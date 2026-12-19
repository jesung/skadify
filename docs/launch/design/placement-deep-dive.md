# Connector placement: is "widest area" the right objective?

Offline analysis and experiment against skadify `f6cbc7b` (placement code unchanged at dev head `f6b13a2`). Nothing in the repo was edited. All files are in `/tmp/claude-0/s/819531289747/scratchpad/algo/`.

## 1. Bottom line

- **The owner's idea is right as the main ranking term, and wrong as the only one.** Hull area of the connector points, used alone, picked sheared parallelograms on symmetric parts, thin slivers on sloped tops, and one top hook where two fit. Each failure was reproduced (section 4).
- **A short lexicographic objective works**: centre of mass between the hooks → highest top row → symmetric → largest area → widest stance → tie-breaks. Run over every valid layout, it matched today's card on 30 of 56 cards across 12 fixtures. The other 26 differ; I judge most to be improvements and 6 need an owner decision (section 6).
- **Recommendation: do not touch the search before Friday.** After Friday, replace the styled selection (pattern fill plus the step-5 card choice) with the enumerate-and-rank selector. Do not add area as a seventh weighted score term: today's `span` term is already an area proxy, and the odd picks come from the weighted trade-offs and the fill heuristics, not from a missing term.
- **Speed**: the experimental selector ran in 0.09–0.85 s per fixture against 0.39–1.84 s for today's `suggest` in the same process, while calling the slower public `checkItems` per site.

## 2. Mechanics

A part hung on Skadis hooks sees five loads. Each one says something different about where connectors should go.

| Load | What resists it | What the layout should maximise |
|---|---|---|
| Weight tipping the top away from the board (COM is `y` out from the back) | The top hooks' lips, in tension. The part pivots on the bottom of its back, so tension per top hook = W · y / (zTop − back's bottom) / number of top hooks | **Top row as high as possible; more top hooks** |
| Hanging straight (in-plane balance) | Vertical reactions on the hooks' seats. A hook cannot pull down, it just lifts. So no hook lifts only if the COM's x lies between the outermost hooks | **COM's x inside the hooks' x interval** |
| Sideways bump or swing (in-plane torque) | Lateral bearing in the slots, times the distance between pieces. Stiffness is the bolt-group polar moment Σr². Slot play 0.15 mm per side gives a wobble of about 0.3/r | **Spread in both directions: this is what area measures** |
| Lower end pulled away from the board | Lower *hooks* only (tabs have no lip), times their distance below the top row | **Lower hooks low** (height, part of area) |
| Lift | Nothing but a lock plug | Not a layout property |

How this relates to "widest area":

- Area is a good single number for the third and fourth rows: it rewards width and height together, and it is zero when either is missing.
- **"COM inside the support polygon" is not the right test for a hung part.** A two-hook Top only layout with the COM far below it hangs perfectly well. The real condition is one-dimensional: the COM's x between the hooks. The tables carry both numbers ("COM-x margin" and "COM-to-hull"); the second is negative on every healthy Top only card.
- The first row is why the top row must be highest, and why two top hooks beat one. Area knows nothing about either.

Where pure area fails, by construction:

1. **One row has zero area**, so area cannot rank Top only at all. Stance (x extent) has to take over.
2. **Area is blind to shear.** A parallelogram has the area of the rectangle; a sliver triangle has the area of the upright one.
3. **Area ignores who carries the load.** A triangle with one top hook can out-area a 2 + 2 with two.
4. **Area alone would lower the top row** when a wider row exists further down (inverted T: four hooks on the base, 160 × 40, tie the triangle from the stem at 6,400 mm²).
5. **Interior points add nothing**, so All rows can never come out of an area objective.
6. **Area cannot tell a hook from a tab**, so Balanced and Hook + tab look identical to it.

What stays a hard rule: the slot lattice and offset; `checkItems` (contact with edge margin, the bed rule, no overlap); `minRowGap`; the 120 mm `maxRowSpan`; `maxSpacing`; lock room; each style's piece counts.

## 3. The proposed selector

**Styles become constraint sets; one objective ranks inside each.**

A style lists the count shapes it admits (top hooks + lower pieces) and nothing about positions:

| Style | Shapes |
|---|---|
| Balanced | 2+2, 1+2, 2+1, 1+1 hooks |
| Hook + tab | 2+2, 2+1, 1+2, 1+1 (hooks + tabs) |
| All rows | 2 or 1 columns, every same-column row within 120 mm, at least 3 rows, at most 8 hooks |
| Top only | 3 (part ≥ 200 wide), 2, 1 |
| Lock-plug ready | Balanced's and Top only's shapes, every top hook with lock room |

One geometric rule replaces `fillPrimaries`, `fillSecondaries`, `fillUnder`, the triangle's `spread` rule and `maxSecondaryOffset`: **nested rows** — one row's x span contains the other's (no overhang).

Then, per style, in order:

1. **COM between the hooks** (tier 2), else any sideways stance (tier 1), else one column (tier 0). D8 is the lower half of this.
2. **Highest top row**, within `TOP_BAND`.
3. **Mirror-symmetric layouts first** (every row centred on one line).
4. **Largest hull area.** For two rows this is exactly height × mean of the two row widths, so it is cheap and easy to explain.
5. **Widest stance.** This is what ranks single rows.
6. Lock: larger free length in 0.5 mm steps. Then more top hooks, fewer pieces (All rows: more), higher row, nearest the COM.

What falls out, and what does not:

- **The triangle falls out** wherever the top row holds only one hook (peaked top, sloped corner). No special pattern or stance rule is needed.
- **On the inverted T and the tower the triangle does not fall out.** The stem takes two hooks, so the objective picks a trapezoid: two on the stem, two 160 apart on the base. That is 10,000 mm² against the triangle's 6,400, and half the pull-out load per top hook. It costs one more hook. This contradicts the owner's sentence on the inverted T literally, though not its intent (wide at the bottom). Owner decision.
- **Lock-plug ready falls out** as a filter on the same objective.
- **All rows does not fall out.** It is a constraint ("fill every row"), and stays one.
- **Hook + tab's 5-piece `wide` and `lock-trio` over a 2 + 2 do not appear**, which matches the owner's "No, keep as is".

## 4. Experiment

`selector.ts` implements the selector on the repo's own `checkItems`, `lockFreeIn`, `offsets`, `rowsIn`, `sitesIn`. Every pick was re-checked whole with `checkItems`; none failed. `run.exp.ts` runs it and today's `suggest` on 12 fixtures. Four rows per plot:

- **today** — `suggest` at `f6cbc7b`.
- **pure area** — area then stance only, free lower rows. The owner's idea taken literally.
- **A** — the full objective over today's shapes and today's column rules.
- **proposed** — the full objective with nested rows (section 3).

Two more variants were tried and dropped; their tables and plots are in `variants/`: free rows with symmetric-first (sliver triangle on the sloped top), and nested rows without symmetric-first (a lopsided triangle on the symmetric peaked top).

Cards identical to today's, of 56: pure area 25, A 34, proposed 30.

### Pure area's failures, as measured

| Fixture | Pure area picked | Problem |
|---|---|---|
| binOnPlate, Balanced | hooks (−30, 50) over (−50, 30) | Skewed parallelogram on a symmetric part; 8,000 mm² against the upright 6,400 |
| box 300 × 60 and 360 × 560, Balanced | (−140, 20) over (−20, 140); (−160, 0) over (0, 160) | Same area as the rectangle, wins on stance |
| 360 × 560, Hook + tab | hooks (−10, 150), tabs (−150, 10) | COM 10 mm from the end hook: one hook carries about 94 % |
| slopedTop, Balanced | hook at the high corner, pair 100–260 mm to its left | Sliver |
| invertedT, Lock (variant A) | triangle, 6,400 | One top hook and one plug where today has two; pull-out per hook doubles |

### Proposed against today: every card that differs

| Fixture | Style | Today | Proposed | Verdict |
|---|---|---|---|---|
| binOnPlate | Balanced, Hook + tab, Lock | (±40) over (±20), 100 down; 6,000 | (±40) over (±40), 80 down; 6,400 | Neutral: wider, 20 mm shorter |
| 100 × 200 | Hook + tab | tabs (±20) at −82.5; 10,800 | tabs (±40) at −62.5; 12,800 | Neutral to better |
| 360 × 560 | Hook + tab | tabs (±60) at −262.5 | tabs (±80) at −242.5 | Neutral to better |
| invertedT, tower | Balanced | triangle, 3 hooks; 6,400; pull 0.085 | trapezoid (±20) over (±80), 4 hooks; 10,000; pull 0.043 | **Owner decision** |
| invertedT, tower, peakedTop | Hook + tab | 2 hooks + 1 tab, stance 40; 2,000 | 2 hooks + 2 tabs 160 apart; 10,000 | Better |
| invertedT, tower | Lock | (±20) over (±40); 6,000 | (±20) over (±80); 10,000 | Better |
| wideTopT | Balanced, Lock | (±40) over (±20) at −31.5; 6,000 | (±60) over (±20) at −51.5; 9,600 | Better |
| wideTopT | Hook + tab | hooks (−53.5, 66.5), tab −13.5: **off-centre on a symmetric part** | (±60), tabs (±20) | Better; today's is a defect |
| slopedTop | Hook + tab, All rows, Top only | all hooks at x 105–145, top 51.5; **COM 95 mm outside the hooks** | hooks −15.5 to 144.5, top 35.5; COM inside by 25.5 | Better mechanically, 16 mm lower: **owner decision** |
| slopedTop | Balanced | hook at the corner (57), pair at −23; 6,400 | hook 22 mm in from the corner (54), pair at −46; 8,000 | Neutral |
| slopedTop | Lock | two hooks in a diagonal, stance 20, COM 115 mm outside | triangle, stance 160, COM inside | Better |
| peakedTop | Lock | two hooks in a diagonal, stance 20 | today's Balanced triangle | Better |
| box 300 × 60 | Top only | trio (−134.5, −14.5, 145.5): **5.5 mm off-centre on a symmetric part** | (−120, 0, 120) | Symmetric, but stance 280 → 240: owner decision |
| notchSlab | all four | centred on x 0 | centred on the COM, x 0.3 | Cosmetic; snap to the part's centre when within 1 mm |

The slopedTop row is the most important finding. With a pair of hooks at one end and the COM 95 mm outside them, the inner hook would need to pull *down* about 2.4 × the weight. It cannot, so the part cocks until the slots bind. "Highest row" followed blindly produces this on any sloped top. I have not seen it reported; it is not print-tested.

### Timing (median of 5, same process, seconds)

| Fixture | today | proposed |
|---|---|---|
| binOnPlate | 0.88 | 0.11 |
| slab | 0.48 | 0.14 |
| 100 × 200 | 0.70 | 0.11 |
| invertedT | 1.37 | 0.27 |
| wideTopT | 1.09 | 0.14 |
| tower | 1.35 | 0.24 |
| slopedTop | 1.38 | 0.75 |
| peakedTop | 1.84 | 0.33 |
| rounded | 0.60 | 0.12 |
| notchSlab | 0.39 | 0.09 |
| 300 × 60 | 0.95 | 0.48 |
| 360 × 560 | 1.38 | 0.85 |

Absolute numbers are higher than DESIGN §6.8's (this machine, under Vitest); the ratio is the result. Timings varied by up to 2× between runs of the harness, so read them as "faster on every fixture", not as exact factors. Two prunings do the work: rows below the best top band are never validated, and a lower row is skipped when height × the widest possible pair cannot beat the best area so far. The worst case is a part with no layout that straddles the COM, where every row is scanned; I did not measure one.

Full per-card tables (positions, pieces, area, stance, both COM margins, polar moment, pull per hook) are in `tables.md`; raw data in `results.json`.

## 5. Recommendation

| Option | Verdict |
|---|---|
| Keep as is | **For Friday, yes.** Today's cards are valid and mostly sensible on rectangles, which is what most users will load |
| Add area as a score term | **No.** `span` already is one. A seventh weight moves every golden unpredictably and leaves the fill heuristics, which cause most odd picks |
| Replace the styled selection | **Yes, after Friday**, as one scoped landing with a plan check |

Expected speed: at least as fast as today; faster once it calls `siteValid` directly rather than `checkItems`.

Risks:

- **Twelve fixtures, all simple outlines.** No holes, no L or U shapes, no real user models. The symmetric-first rule could prefer a small symmetric layout over a much larger lopsided one on an irregular back; I did not find a case, and did not search for one.
- **Ranking "COM between the hooks" before the top row** lowers hooks on sloped tops. That is a deliberate break with "top hooks in the highest row" and needs the owner's yes.
- **Nothing here is print-tested.** The mechanics are first-principles statics.
- **Dropping `maxSecondaryOffset`** lets tabs sit up to 60 mm sideways of the hook above. I see no mechanical reason against it, but no evidence for it either.
- Multiconnect has no styles and uses the scored path; it is untouched and keeps `S_place`.

Migration steps:

1. PLAN.md with the six decisions below settled; `mergereceipt check PLAN.md`.
2. Export `siteValid`; add the selector beside the current search behind a test-only switch; run both on every fixture and diff the cards.
3. Switch the styled branch of `searchMode`. Delete `primaryChoices`, `fillUnder`, the `spread` fill, the twin machinery, the step-5 styled block, and `PatternDef.lower` positions. Keep `patternId`s by mapping each shape to its existing id (UI, feedback and e2e read them); the trapezoid maps to `balanced`.
4. Keep `score` and `terms` on `Suggestion` for Multiconnect; for styled cards either fill them from the new keys or make them optional.
5. Rewrite DESIGN §6.8 steps 3–5 and §7.6; decision-log entry.

Tests and goldens that would change:

- `test/unit/search.test.ts`: the slab golden's `S = 0.8331` and terms (positions unchanged); the `fillUnder` unit test (function removed); "Balanced on a diagonal row"; binOnPlate keys; the 100 × 200 lower-row assertions for Hook + tab; "D8 on the cards: a wide top on a narrow stem" (Balanced would now have two top hooks there); the mirror test (still mirrored, positions move by the COM centring).
- `test/unit/searchTopRow.test.ts`: "inverted T: Balanced is the triangle" (if the trapezoid is accepted); "a T with a wide top keeps 2 + 2" (still 2 + 2, wider); the brute-force oracle needs the nested-rows family and the COM tier, and its sloped-top case fails by design.
- Unchanged in the experiment: slab, rounded corners, 100 × 200 except Hook + tab, All rows everywhere except the sloped top, Top only everywhere except the sloped top and 300 × 60.
- Not checked: 200 × 28 / 30 / 32 (D12), smallBack, the 20 × 16 contact, holder's bed case, `session`, `controller`, `sample`, `feedback` tests and the e2e journey. They read `patternId`s and labels and need a run.

## 6. Decisions for the owner

1. **Inverted T and tower, Balanced:** four-hook trapezoid (two on the stem, two wide below) or keep the three-hook triangle? I recommend the trapezoid: half the pull-out load per top hook for one more hook.
2. **Sloped tops:** may the top row drop (16 mm here) so the hooks straddle the centre of mass? I recommend yes.
3. **Symmetric parts always get symmetric layouts**, even at a narrower stance (300 × 60 Top only: 240 instead of 280)? I recommend yes.
4. **Balanced on a square back:** lower hooks 80 mm down directly under the top ones, or 100 mm down and 20 mm inward as today? Area says the first; the difference is small.
5. **Tabs free of the 20 mm sideways limit** (160 apart under hooks 40 apart on the inverted T)? I recommend yes.
6. **Lock-plug ready with one top hook** (peaked top): triangle with one plug, as proposed, or no change?

## Files

- `/tmp/claude-0/s/819531289747/scratchpad/algo/report.md` — this report
- `/tmp/claude-0/s/819531289747/scratchpad/algo/tables.md` — per-card comparison and timing
- `/tmp/claude-0/s/819531289747/scratchpad/algo/results.json` — raw results
- `/tmp/claude-0/s/819531289747/scratchpad/algo/selector.ts` — the experimental selector
- `/tmp/claude-0/s/819531289747/scratchpad/algo/run.exp.ts`, `vitest.config.ts`, `shot.mjs` — harness (`./node_modules/.bin/vitest run --config ./vitest.config.ts`, then `node shot.mjs` for the PNGs)
- One plot per fixture, `.svg` and `.png`: `binOnPlate`, `slab`, `box100x200`, `invertedT`, `wideTopT`, `tower`, `slopedTop`, `peakedTop`, `rounded`, `notchSlab`, `box300x60`, `back360x560`
- `/tmp/claude-0/s/819531289747/scratchpad/algo/variants/` — the dropped variants' tables and plots, and the first pure-area run
