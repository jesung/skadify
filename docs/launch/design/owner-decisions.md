# Owner decisions for the UX revamp (2026-12-16)

These come from the owner's answers to questions asked during the session. Workers apply them as given and record them in DESIGN's decision log.

1. **Scope and date:** "We will revamp and we will make Friday." The revamp goes in Friday's release (2026-12-18). It goes live only after the owner reviews the initial design revamp.
2. **Remembering settings:** on by default, with a visible "Forget my settings" button. The board, fit and use are stored in browser storage (localStorage) on the user's device, and nothing is sent. The privacy page states what is stored.
3. **Lock plugs:** the app links to existing plugs instead of generating them. Show the free height and link to a sized plug model (e.g. MakerWorld 92747) with a plain anchor, so the app makes no requests.
4. **Hand-editing hooks:** part of the first revamp. Click a slot to add, remove or move a hook; undo is included.
5. **Layout cards:** show only the filament the connectors add, in grams from their volume. No print-time estimate.
6. **Fit-test plates:** raised letters (A/B/C) on the plates, matched on screen. This is new geometry, so the owner needs to test-print it this week.
7. **Sample model:** our own simple bin, like the binOnPlate test part. There is no licence question. *Superseded by decision 36 (2026-12-18).*
8. **Phones:** full parity. Every screen is tuned for touch as well as desktop.

## Roadmap item (not for Friday)
9. **Swap an existing connector**, in the owner's words: "auto-detection of an existing connector solution and replacing it with a different one. We dont need it for Friday but it would be very useful". Example: a model that already has Skadis hooks gets Multiboard slots instead. Record this in TODO.md as a roadmap item in the next landing that touches TODO.

## Layout decisions (2026-12-17). Already true in f6cbc7b; record them in DESIGN's decision log in the next landing that touches DESIGN.
10. **Triangle (1 hook on top, 2 below):** use it "Wherever it gives a wider stance". That covers the inverted T, the tower, and peaked and sloped tops (the owner's answer).
11. **Prefer more top hooks:** "No, keep as is". Within the top band the score still picks the pattern.

## Placement method (2026-12-17, owner answers to the widest-area deep dive, docs/launch/design/placement-deep-dive.md)
12. **Replace today's styled selection with the new method before Friday.** Owner's answer: "Before Friday".
13. **Inverted T and tower, Balanced:** a 4-hook trapezoid, with two hooks on the stem and two wide below. This replaces the 3-hook triangle (supersedes decision 10 for these shapes). Owner chose "4-hook trapezoid".
14. **Sloped tops:** the top row may drop so the hooks straddle the centre of mass. Owner chose "Yes, straddle the weight".
15. **Symmetric parts always get symmetric layouts**, even at a narrower stance. Owner chose "Yes, always symmetric".
16. The coordinator settled the rest of report §6 on the report's own recommendations:
    - Balanced on a square back follows the area rule (lower hooks directly under the top ones).
    - Tabs are free of the 20 mm sideways limit.
    - Lock-plug ready with one top hook becomes a triangle with one plug.

## Placement defaults and step confirmation (2026-12-17)
17. **Every step asks, and none is answered automatically.** Owner: "Even if we can do every step automatically, we should still get the user to confirm. This is most evident in the connector placement stage where it keeps skipping to export. Every step should be clearly called out to the user, even if the ask is "looks good"".
    - Each step waits for its own primary press.
    - Remembered or suggested values pre-fill the step but do not answer it.
    - After an answer, the flow moves exactly one step.
    - Model always waits for Continue, which supersedes L1's notice-only rule.
    - The frame is changed in stream A ("Frame fixes from review").
    - Step components in stream B must never call an answer on their own.
18. **The review's four safer placement heuristics stand for now.** Owner: "Keep the four heuristic for connector placement for now". They are:
    - the centre of mass sits at least 25 % of the hook spread inside the end hooks;
    - symmetry may lower the top row;
    - a style with no symmetric layout falls back to an unrestricted one;
    - narrow symmetric strips get one centred column.

## Wide connector spacing and silent changes (2026-12-17)
19. **Wide connector spacing: a warning and a user setting.**
    - Owner: "Let's add in a warning and option for the user to adjust the tolerance for wide connector positioning."
    - Why: a print that shrinks moves the outer connectors closer together. A Skadis hook has 0.3 mm of side play in its 5.0 mm hole, so two hooks 160 mm apart bind beyond about 0.19 % shrinkage.
    - The setting is a spacing correction in percent, default 0, chosen by the user. It is never changed automatically.
    - The warning appears on layouts whose outer connectors are wide apart, and it points to the setting and to the slicer's own shrinkage setting. Using both corrects twice.
    - The Skadis fit test gains a plate with two hooks 160 mm apart.
20. **Never change the model without telling the user.**
    - Owner: "Never adjust the model without telling the user."
    - Every change skadify makes to the user's part or to its connectors, away from what the user set, is named on screen where it applies and on Review. This covers repairs, clamped parameters, spacing and fit.
    - No silent defaults move geometry.
21. **Strong enough in the weakest print orientation.**
    - Owner: "Most of these accessories will be printed with the hook upright. We need to make sure it's strong enough in its weakest orientation."
    - Hooks are designed for, and rated at, the upright print (as it hangs, with layer lines across the lip). Advising a better print orientation is extra and is never what keeps the hook strong.
    - A strength study is under way. Its geometry changes come to the owner before they land.
    - Owner's printer: Bambu Lab X2D.
22. **"Test pieces", not "plates".**
    - Owner: "Don't use the term plate to refer to individual test pieces. In 3d printing, that will be confused with the print plate."
    - The fit-test objects are "test pieces", in copy and in docs. "Build plate" keeps its usual meaning.
    - The Multiconnect "backing plate" stays. Owner: "Backing plate is fine since that's clear".

## Hook strength (2026-12-17)
23. **A thicker hook lip: 3.4 → 4.5 mm.**
    - Owner, on the upright-strength study: "Let's just make it thicker."
    - Printed upright, the weak point is the lip root behind the board. The study's hand estimate puts the gain there at about 1.75 times; it is not a test result, and the home test (T0 against T1) is what confirms it.
    - Nothing else about the hook changes: width, height in the slot, drop, the install lift and lock-plug room stay as they were.
    - The lip now needs 4.8 mm behind the board, inside the 6.0 mm the app assumes. The real gap between a Skadis board and the wall is still unmeasured.
    - The study is filed as `docs/research/hook-strength-upright-2026-12-17.md`. The print advice now names the lip root, not the neck.
24. **A hollow core in the hook lip, so it prints as walls.**
    - Owner: "Setting wall count speficially for this part is tricky on the Bambu slicer. A hack is to insert a small vertical hollow cylinder along the weak point to add more material."
    - A slicer puts walls around every hole. Six thin closed vertical holes (0.3 mm) inside the lip make it print as walls at the slicer's default 2 walls, where the layers just above the lip root were sparse infill.
    - Where they go comes from a slice study (`docs/research/hook-core-void-slice-2026-12-17.md`), sliced in PrusaSlicer at Bambu-like settings because Bambu Studio could not be downloaded there. A single centred hole, as suggested, did little; a 2 × 3 grid just behind the lip's board-side face made the root layers fully solid.
    - The holes are closed and inside the hook: its outside, fit and install do not change. They are part of the hook's design, so no notice (decision 20). The print advice no longer asks for 4 walls.
    - Still to confirm: one slice in Bambu Studio's preview (by line type), and the break test of the strength study.

## Lock plugs, version and checkers (2026-12-17)
25. **The lock-plug link is confirmed.** Owner: "The makerworld link you sent before does have many sizes from 2 to 15 mm so we should be covered."
    - The link is MakerWorld 92747, IKEA Skadis Lock Plug.
    - The review's "owner to confirm" on the link target is closed.
26. **Launch is v1.0.0 with a clean history.** Owner: "Version number for launch will be v1.0.0 with a clean history."
    - The public repository starts from a fresh history at the release.
    - The working history stays in this repository.
27. **Each stream keeps its own checker.** The coordinator's stream has no Codex, so the integration branch keeps `claude/fable-5-2` as its checker.
    - The owner's stream on `rv-ui` keeps Codex, the owner's choice there (86f1a8b).
    - When either branch merges the other, `.mergereceipt/config.json` keeps that branch's own checker.

## Remembering choices and loads (2026-12-17, on the research in docs/research/storage-and-loads-2026-12-17.md)
28. **The privacy switches are added.** Owner: "Add the privacy related switches."
    - Decision 2 now works like this:
      - A "Remember my choices on this device" switch on /privacy/, on by default. Off deletes the settings and stops saving until it is switched back on; only a `{"remember":false}` marker is kept.
      - A short fixed line sits beside the remembered controls from the start.
      - Forget's wording makes clear that remembering stays on.
      - Settings are deleted 12 months after the last change.
      - The privacy page says it is browser storage, not a cookie, with no third parties, and says how the switch works.
    - Basis: UK PECR reg 6 as amended from 5 Feb 2026 (website-appearance exception: clear information and "a simple means of objecting"), and the ICO's guidance ("you must stop storing" once someone objects).
29. **No question about the expected load. Helpful tips instead.** Owner: "Asking the user about expected load seems inane. We're not a white glove 3d modeling service. We can add a "did you know?" / helpful tips section but shouldn't be overloading the user with unnecessary steps".
    - No load question and no load verdict. DESIGN §1.2 (no load ratings) stands.
    - A short "Did you know?" tips section, which asks nothing and adds no step, carries the strength study's lessons:
      - only top-row hooks hold against tipping;
      - for heavy loads, print on its side;
      - PETG is for heat, not strength across layers;
      - lock plugs;
      - Spacing for shrinkage.
    - Copy, same day. Owner: "Keep the tips more generic, like printing the connector sideways can improve its strength. Or shrinkage can lead to connector misalignment. … using a light, playful tone. If there are specific studies we can cite, we can include them too."
      - Eight generic tips, each fact-checked against the source it cites (six cite one); DESIGN's decision log lists them. Seven since the owner's review ("remove the print screen version of the tip. Once is enough"): the on-its-side tip went, as Print's Suggested line says it.
    - Revision, same day. Owner: "There should be an easy way to dismiss. Typically you see an 'x' and 'don't show me this again'. Printing it lying down and printing it on its side are not the same thing. Let's not overclaim the lock plugs that fit. We can suggest it as possible options to try but I haven't and won't be testing it for tomorrow. The copy feels a bit verbose overall." Then: "the tips should also be attached to the bottom of the page so on a bigger screen, it shows up on the bottom."
      - An × hides the card for the visit; "Don't show tips again" also stores `tips: 'off'` while the device remembers choices; Forget now brings the tips back.
      - Shorter copy; the first tip is "Try printing it on its side"; the lock plugs are offered as ones to try, untested.
      - The card is docked at the bottom of the Print step, above its primary.

## Hook width (2026-12-17)
30. **The default Skadis hook width is 4.6 mm.** Asked "Change the default hook width to 4.6 mm and print a retest set?", the owner answered: "Use 4.6 and retest".
    - Evidence, the owner's lettered fit-test print on a Bambu Lab X2D:
      - flat on the bed: A 4.8 and B 4.7 "cleared but with some effort and scraped"; C 4.6 "cleared without rubbing"; G (two hooks 40 mm apart, 4.7) "does fit, just rubs a bit";
      - on supports: D 4.7 did not fit; E 4.6 and F 4.5 cleared, with effort, and scraped.
    - The first coupon print (2026-12-16) had found 4.6 comfortable and 4.8 scraping.
    - The side clearance goes from 0.15 to 0.20 mm per side in the 5.0 mm slot. The hook height (6.3), lip and hollow core stay. Multiconnect is untouched.
    - The fit-test set follows the default: A/B/C 4.7/4.6/4.5, D/E/F on supports 4.6/4.5/4.4, G and H 4.6.
    - A fit the user has stored stays as it is; only the default moves.
    - Waiting on the owner's retest of 4.4 and 4.3 mm on supports: the 0.1 mm "make hooks narrower" offer and the "Try printing it on its side" tip are unchanged until then.

31. **Test piece H prints standing.** Owner: "the orientation for h doesn't make sense. Nobody would print a skadis item like that. Rework the geometry so it can be printed standing up. That's the most realistic and would be most indicative of what kind of shrinkage will happen".
    - H is now an L-shaped piece, like a Skadis shelf: a 172 × 20 mm backing plate, 3 mm thick, on a 10 mm foot along its front, with the two hooks 160 mm apart on its back at the height a real part's would be.
    - It prints as it hangs, standing on its foot, so it shrinks as a real part printed upright does. The hooks' lips print on supports, as on any hook printed standing.
    - It takes about 13.5 cm³ of filament (7.9 before).

## Hook width follows the print orientation (2026-12-17, evening)
32. **Hooks printed on supports are built 0.4 mm narrower, said when the width changes.** Owner: "4.6 will clear comfortably if the piece is printed upright but not if it's raised and on the side." Then, on where to say it: "Don't say it when the user is about to hit print. Say it when you make the modification." And: "Build logic now".
    - The retest on a Bambu Lab X2D, in the owner's words: "Test cards B and G fit fine. F barely scraped by and E would not fit. We need to reduce the width even further on prints with sideways supports." As relayed: B 4.6 flat, G two hooks 4.6 flat, E 4.4 and F 4.3 on supports (the pieces decision 30 waited on; the downloadable set's E and F are 4.5 and 4.4, so the file printed is recorded as relayed, not reproduced from the tree).
    - Reading: flat, 4.7 scrapes and 4.6 is clean, one 0.1 step; on supports 4.3 barely scrapes, so 4.2 is the first width expected clean.
    - `SUPPORT_MARGIN` = 0.4 (4.6 → 4.2) wherever supports touch the hooks' sides (on its side, a file lying on its side); none as hung or upright. Confirmed by the confirmation print on supports, E 4.2 and F 4.1: "both E and F go in clean" (owner, 2026-12-17). 0.4 is the smallest narrowing printed clean, so it stands.
    - The engine computes it per orientation (`supportMargin`, `orientation.widthAt`); the screen says it beside the orientation control at the moment it changes ("Hooks now 4.2 mm (from 4.6)"), not on the Print step's way out. The opt-in "Make hooks 0.1 mm narrower" goes when that is wired (stream B).
    - The hollow core keeps its six pins at 4.2 (1.15 mm to each side, 0.55 needed); 4.2 is below the slice study's narrowest (about 4.3), so unsliced.
    - The "Try printing it on its side" tip goes from the tips list, together with stream B's end-to-end check that reads it; the Print step's own suggestion stays. Owner: "remove the print screen version of the tip. Once is enough." The lock-plug tip stays.

33. **A user's test-piece download holds A to C.** The owner (relayed in paraphrase, 2026-12-17; the exact words are not on record): skip H for users, and asked whether test pieces should rather be based on the model the user uploaded, since the size of the user's part is not known when the pieces are offered.
    - The user's Skadis download is the flat fit set A, B, C (`USER_SKADIS_PIECES`). H is skipped for users; D to F and G stay in the full set, the owner's own fit test.
    - Test pieces from the user's own model are a roadmap item after launch (`TODO.md`, "Fit test from the user's own part").

## The public repository and the release commit (2026-12-18)
34. **The public v1.0.0 commit leaves out the working records, has a noreply author and names mergereceipt.**
    - What it holds. Owner: "Leave out .mergereceipt and docs/research from the public repo". Then, asked whether to ship only `.mergereceipt/config.json`, with `AGENTS.md` on the mergereceipt 1.1.0 text: "Ship config only".
      - Reason: mergereceipt is published (PyPI 1.1.0, https://mergereceipt.com), so a cloner who installs it gets a working loop from `config.json`; `checks/` and `receipts/` are the private working history.
      - Left out: `docs/research/`, and every file under `.mergereceipt/` but `config.json`, listed from the release commit's own tree (`tools/release-clean-history.sh --public`). Everything else stays, `docs/launch/`, `AGENTS.md`, `CLAUDE.md` and `TODO.md` included.
    - The author. Owner: "Use noreply address", account "jesung": `Jesung Park <5534099+jesung@users.noreply.github.com>`, as author and committer, and as the tag's tagger.
    - The message. Owner: "We can add a "built with mergereceipt" or something similar in the commit to point people to the site as well", then "add to README". The release commit's message is exactly `skadify 1.0.0`, a blank line, and `Built with mergereceipt: https://mergereceipt.com`; and README is to carry a short "Built with mergereceipt" line too.
      - That line is an exception to DESIGN §13's rule that commit messages name no tool, for the release commit only.
    - The domain. The live site is https://skadify.app, deployed from `main`; the docs that said skadify.dev were stale and now say skadify.app.
    - Still the owner's: making `jesung/skadify` public or publishing a new repository (`docs/HOSTING.md`, open questions).

## The guided flow (2026-12-18, the owner's review of 0.9.0 on the live site)
35. **skadify chooses, shows the choice and asks for one press; fit and print position are not asked.**
    - Owner: "The app can make choices for the user but my point is that we shouldn't do it silently or dump a hundred data points at once. If it's a visual decision like where the connectors go or what the orientation is, a "Looks good!" button that is visually captivating will be enough with a "No, this isn't right" type button as a decline. Make the user experience delightful, not add friction."
    - Side and way up are one card. Owner: "We should automatically select the side, and ask the user to confirm if it looks good or click on the side they want the connectors mounted", and "Can we not combine it with step 3 to set side and orientation in one go?" The chosen side is filled and the board is drawn behind the part, as before the revamp.
    - Fit is not on the normal path. Owner: "we should not be asking general users about fit ... This is an advanced level customization that should be optional ... Why force them to print a test file?"
    - The rotate buttons name the turn. Owner: "The turn left/right never made sense to me. Why not clockwise/counterclockwise or +/-90 degrees?"
    - This supersedes decision 17 at `/` for Model, Side, Fit and Print, which skadify answers itself (`autoStep`, `src/app/guided.ts`); Board, the side with its way up, Use and the hooks each keep one press. The nine-step panels stay at `/#classic` until the owner settles the guided flow (`TODO.md` GF1).
    - Storyboard: `docs/launch/design/storyboard/`.
    - The cards are a flat bar (owner, same day, on 0.9.1): "all of the yellow highlighting in step 2 makes it hard to see what's actually going on. We should be more restrained. We are also highlighting a bunch of things in the model without explaining what they are. The interaction card on the bottom ends up covering too much of the model. Why don't we try a version where it's flatter with a back button on the left, 'this isn't right' type button in the middle, and 'looks good' on the right?"
      - Each card is a slim heading at the top of the view and one bar along its foot: Back, what declines or adjusts, the button that goes on.
      - The example hooks are their own shape with no frame or dashes round them, the tint on the side against the board is lighter, and a key under the heading names each colour. The storyboard pictures show the earlier card.

## Sample models (2026-12-18)
36. **Three sample models of our own: a wall planter, a headphone hanger and a tray.** This supersedes decision 7's bin.
    - Owner: "Is there a more beautiful model we can use as an example? It should be something people want to actually print out, not an ugly box. Is there something we can use without license issues?" A licence search found no third-party model we can use, so the three were drafted as original shapes, generated in code. The owner chose them from six drafts: "We can use A, B, and a new model that's more like a tray."
    - "This replaces the sample model in the app as well. It needs to be consistent with what we show in the picture": the link-preview picture shows the planter.
    - On the guided drop card, "three named buttons moved below the 'choose a file' button": "Or try a sample:", then "Wall planter", "Headphone hanger", "Tray". The nine-step panel at `/#classic` keeps its one "Try a sample model" button, which loads the planter.
    - The tray's back is 80 mm ("the backing is far too deep", meaning too tall). 80 mm is the shortest today's back-face selector takes as a back; at 70 and 75 mm it says it can't tell which side is the back. At 80 mm one of the tray's five Skadis options, "Hooks in every row", is not built. Accepted for now; shorter once the owner's rework of the back selector lands.
    - The headphone hanger's arm is shaped so the part prints upright without supports (its underside at 45° or steeper). Skadis hooks still need supports, as for every part.
    - Pictures on the buttons (owner, same day): "For the samples, we should show small images instead of only text." Each button shows its model drawn in the page from its own shape, in the part's grey, above its name: no image files, chosen over pictures rendered from the 3D view. Their code puts the first load 73 bytes over its 73 KB limit; the owner raised the limit to 74 KB rather than hold the pictures until the nine-step panels go (`TODO.md` GF1 still brings it back to 70).
    - On a phone the guided 3D view has its full height before a model too (it was 40 % of the screen, an older rule of the nine-step panels winning): chosen so the pictures fit, and the board pictures' screen gets the room as well.
    - The shapes are a file of their own (2.3 KB; 3.0 KB with the pictures), fetched from the site in the background when the page is idle, beside the later steps' file, so the first load does not grow. The owner first chose to load them on click; told that a sample clicked in flight mode would then fail (the README's and the privacy popover's way to check that nothing is sent), they chose the background fetch.

## Print position (2026-12-18)
37. **The slicer decides the print position; skadify names none and turns nothing (2026-12-18, on 0.9.2).**
    - Owner, on "If it offers to turn the part, say no": "We're overreaching here. We should let the user determine the best orientation with their slicer. We're not trying to replace slicers here. Unless you want to guarantee printability, we shouldn't ever make claims to print in a certain orientation." Then: "We should also not rotate the model if we're doing this -- Keep the orientation as-is and let it be decided by the slicer."
    - At `/` the download is the part as it lies in the user's file (`Controller.keepAsFiled`), the download card says so and says nothing of supports or position, and the Print position link is gone. (Amended by decision 85, 2027-01-01: the card has a button that names supports, and pressed it narrows the hooks.)
    - The hooks are the set width in every case: decision 32's narrowing for a position with sideways supports is not applied, since the position is not skadify's to know. The fit slider is the remedy. (Amended by decision 85, 2027-01-01: with the card's button pressed the hooks are 0.4 mm narrower than the set width.)
    - This supersedes P1 and decision 32 at `/`. (Amended by decision 85, 2027-01-01: decision 32's 0.4 mm is applied at `/` while the button is pressed, and only then.) The nine-step panels at `/#classic`, the help page and README still carry the Print step and its advice (`TODO.md` GF8).
    - The hook-width slider's number rises left to right (owner: "snug - loose are flipped in orientation"): Loose on the left, Snug on the right.

## Side and way up (2026-12-18)
38. **The way up first, then the side for the board.** This reworks how skadify suggests the side; it supersedes the earlier allowance that trays may choose their floor.
    - Owner: "We are going to re-examine skadify's auto 'back' selector. It currently looks at the largest surface area but that's not always the case. This came up as we're redesigning the sample model to a tray. The real question is identifying the correct orientation for up then figuring out which side makes most sense to attach to the wall. We are missing this crucial step. Rework the logic so our recommendations are more robust."
    - For a part with an opening (a tray, a bin, a cup, a planter) skadify finds the opening, keeps it facing up, and suggests a wall of the opening: the one with the most room for hooks, then the largest. A tray is no longer suggested by its floor.
    - The floor stays in the list, last, for a part whose opening is meant to face out from the board.
    - When two readings are equally good, skadify asks instead of suggesting: a part with two openings, a deep box that lies on its side in the file (it is the same shape as an open-front cubby), a round dish whose walls take no hook.
    - A part with no opening gets the suggestion it got before, with two repairs: a plate whose two faces differ only by rounding is still suggested, and the print-in-place holder is suggested by its plate.
    - The words: the suggested row and the step value read "Suggested side". The reason is "it keeps the opening facing up.", "it is the largest flat side." or "it holds hooks best.". Hangs says "Chosen for you: the opening faces up." The guided card says "skadify picked this side and this way up:" and the same reason.
    - Measured on 19 test shapes, each in 6 file positions (114 cases): before, 33 right suggestions and 68 wrong. Now 80 right, 14 wrong and 20 where it asks. As modelled, 18 of 19 right and none wrong. The rules were set on these shapes, so six more shapes were tried afterwards without changing anything (the three samples, a thick pen cup, a magazine file, a tray with a hand slot): 25 right, none wrong, 11 asks of 36. In all 11 asks (the headphone hanger out of its shipped position, the thick cup always) the right answer is not among the first two rows. The magazine file and the hand-slot tray are resized versions of shapes already tried while the rules were being set, so they are weaker evidence than the cup.
    - Known limit, said in Help: an open-front cubby printed on its back looks like a bin and is suggested as one; pick its closed panel in the list.
    - The three samples (decision 36) are unchanged: each is suggested by its back, top up. At 70 and 75 mm the sample tray's back is now suggested as at 80 mm; the height is still the owner's to choose (`TODO.md` SM3).
    - Open, for the owner:
      - A deep box whose opening lies sideways in the file: ask (as built) or suggest it as a bin?
      - "it holds hooks best." says "hooks" on Multiboard and openGrid too, where the copy rule says "slot". It shows only when a larger side ranks below the suggestion.
      - The guided card's sentence is new wording; it no longer says "the way up it is in your file".
    - Not done here, queued: better suggestions for parts with no opening (an L-bracket's longer leg; the way up of a peg plate or a wedge that is not upright in the file), and the way up in a file whose part is turned off its axes.

## Saving choices on this device (2026-12-18)
39. **The settings store stays as built; `TODO.md` G1 closes.**
    - Asked whether to change two store behaviours that G1 had flagged as going against DESIGN §2.2, now that the note beside Board, Use and Fit reads what is stored (`src/ui/DeviceNote.tsx`), never the in-memory copy, and so never claims more than is there. The owner chose "Keep code, fix docs" (recommended).
    - A change saved over a stored value that cannot be read replaces it. Leaving it, as §2.2 said, would stop remembering unseen until Forget, while the note says "Your choices will be remembered here." A read still leaves it.
    - A save the browser refuses (full storage) removes the stored record; the note then says nothing is stored.
    - Switching remembering back on saves nothing until the next change, and the note says so until then.

## Suggesting a side (2026-12-18)
40. **skadify always suggests its top-ranked side.** This supersedes decision 38's "When two readings are equally good, skadify asks instead of suggesting" and answers its first open question.
    - Owner, on the cases where skadify stops to ask: "we don't need to fix every possible case. We make best efforts to reduce work for the user but if we're wrong, that's an extra click for the user". Asked whether that covers every such case or only the deep box lying on its side: "suggest the top-ranked side".
    - The first side in the list is suggested whenever something can hang by it: a cube's equal sides, a part with two openings, a deep box lying on its side in the file, a round dish, and a larger face elsewhere in the list. Nothing is suggested only when no side can hang (a part with no flat side), and the guided "Pick the side" card stays for that case.
    - Measured on the same 114 cases: 95 right and 19 wrong suggestions, no asks (before: 80 right, 14 wrong, 20 asks). Of the 20 former asks, 15 are now right (a narrow tray, a deep bin, a cup and a scoop bin lying on their side; the shelf on gussets) and 5 wrong (the open-front cubby, one L-bracket pose). On the six held-out shapes, 25 right and 11 wrong (the headphone hanger sample out of its shipped pose, and a cup with a thick rim), which were asks.
    - The open-front cubby as modelled is now suggested as a bin, wrong in every file position; Help says to pick its closed back panel.

## The public repository (2026-12-18)
41. **The working repository becomes skadify-archive; the release goes to a new public repository.** This answers the release checklist's open question "one repository made public, or a new public one".
    - Owner, asked what holding a private repository is for: "We will be working in public after the launch". Then: "we can rename to skadify-archive and create a new repo".
    - At release `jesung/skadify` is renamed `jesung/skadify-archive` and stays private, with every branch, tag and receipt. A new public `jesung/skadify`, created empty, receives only the clean 1.0.0 commit, and Cloudflare's Workers Builds is reconnected to it. The issues URL keeps its address, since the new repository takes the name.
    - Before the new repository exists, every clone's `origin` is re-pointed to the archive: GitHub stops redirecting the old name once a new repository uses it, so a stale `origin` would push working branches to the public repository.
    - Nothing is renamed before the release: Cloudflare deploys skadify.app from the current repository until then.
    - Still open: whether print logs and research notes after 1.0.0 are published or kept in the archive.

## The header (2026-12-18)
42. **The version and a GitHub link are in the header on every page.**
    - Owner, on 0.9.5: "I noticed the version number doesn't show outside of the main loading page. We should have it on the top left corner so it's always visible. We should also add a github icon and link it to the public repo."
    - Beside the wordmark, `v0.9.5` in small muted type; pointing at it shows the full line with the commit. The footer keeps its line where it shows.
    - At the header's right end, after Feedback, the GitHub mark links to `https://github.com/jesung/skadify` in a new tab. It is GitHub's own icon (Primer Octicons, MIT; its notice is in `THIRD_PARTY_LICENSES.txt`), unchanged, in the header's text colour, as GitHub's brand page allows for "a social button to link to your GitHub profile or project".
    - The branding rule ("the wordmark is the only branding") stands: the mark is a link to the source, not skadify's branding.
    - Until the release the repository is private, so the link shows GitHub's 404 to anyone but the owner, as Feedback's does.

## How the boards look in the 3D view (2026-12-18)
43. **The 3D view draws each board's own openings.**
    - Owner: "what's the difference between multiboard and opengrid? The previews looks the same". Both were drawn as the same 20 mm round snap heads, 25 against 28 mm apart. Offered drawing each board's openings: "let's do that now".
    - openGrid: 25 mm square openings at 28 mm (openGrid's own source). Multiboard: large octagons with small holes between, at 25 mm; Multiboard publishes no hole sizes, so they are the start page's picture to scale. Skadis is unchanged.
    - Drawing only: the slots skadify builds, where they go, and the size rule are unchanged.

## Pointing at a hand-placed hook (2026-12-18)
44. **Pointing at a hook in the hand-placement list lights it in the view, and the first load may grow to 75 KB.**
    - Owner: "when mouse hovering on the right pane, we should highlight the corresponding connector in the model preview." The mouse over a hook's row, or the keyboard in it, draws a larger, thick ring round that hook in the view. Pointing selects nothing and is no undo step. A touch is a tap, not pointing.
    - The connectors are drawn as one body, so the ring round the hook is what lights, not the hook's own shape.
    - The reverse, from the owner's earlier GF2 note: the mouse over a hook in the view shades its row in the list. Built the same day; GF2 is closed.
    - Asked how to make room when this took the first load past 74 KB: "Raise to 75 KB". The budget is 75 KB until GF1 takes the nine-step panels out, then 70 KB again.

## The consolidated asks, answered (2026-12-18, late evening)
The owner answered a list of seventeen open asks in one reply.
45. **Remove the nine-step panels before launch (GF1).** "yes" to both: remove the Board, Hangs, Use, Print, Review and After panels, the step list and `/#classic`, keeping the four drawers (Model, Side, Fit, hand placement); Print loses only its panel and stays a hidden step skadify answers (its removal from the app's logic touches the 3MF export: after launch); the "Did you know?" tips go with the Print panel. Tests: move the privacy, speed and journey specs to `/` first, then delete the specs of removed panels, adding a guided test wherever coverage would be lost.
46. **The header on phones takes two lines.** "agreed. Make sure this works on all the popular phone sizes." The name, version, a shortened badge and the GitHub mark on one line, the links on the other.
47. **Copy.** OS5: "say slots there" (the side reason on slot boards); the seat card's "skadify picked this side and this way up: <reason>" and the hanger's "the opening" are kept. The hook-lip tip (GF5) is dropped. "The three questions" are Board, the side with its way up, and Use, as built ("yes"). The fit-test line that read as a tested fit on both slot boards ("I tested whatever you asked me to print"; the print log records the first slot set on Multiboard and nothing on openGrid) now says what holds by construction: both boards use the same test pieces.
48. **A much shorter sample tray.** "If the height is 80 mm now, try 35-45 mm" (SM3).
49. **The "Not legal advice." lines go** from `COMMERCIAL.md` and `CLA.md` ("remove both"). A lawyer's read of LICENSE, COMMERCIAL.md and CLA.md is on the owner's launch list.
50. **The roadmap's Now is replacing a model's own connectors.** Owner: "the suggested now items don't seem that high priority. Most useful feature would be the auto detection or at least the ability for user to say 'this surface has the connectors' and automatically remove them so we can replace with our existing logic. pegboard can move to later, drop the lock key, and remove the shipped lines."
51. **Repository and records.** No issue forms for 1.0 (Feedback's pre-filled link is untested with them). The CLA allowlist keeps the owner. Print logs and research notes stay private, in `skadify-archive` (HOSTING open question 1). The planned version line on `/privacy/` is dropped (the header shows it on every page). The unbuilt weaker-wording fallback leaves DESIGN (PW1).
52. **Readable page text for search engines.** "agreed": Help and Privacy rendered as HTML at build time, and a short static summary on the home page, its text to the owner first.
53. **On a phone the step strip is one line: the five numbers, and the current step's name beside its number.** Put to the owner when the two-row header showed the guided strip ("1 Board 2 Your part 3 Use 4 Hooks 5 Download") wrapping to two lines from 360 to 440 px: "agree with your recommendation".
54. **Help and Privacy are rendered to HTML at build time with `preact-render-to-string`** (MIT, a build-time dev dependency: nothing of it ships to the browser), not a renderer of our own: "add it".
55. **The home page's static summary**, as put to the owner: "approved". Heading "skadify: hang your 3D prints on a wall board"; "skadify adds connectors to your 3D model so it hangs on a wall board: hooks for IKEA SKÅDIS, slots for Multiboard and openGrid (Beta)."; four steps: "Pick your board.", "Drop an STL, 3MF or OBJ file, or try a sample.", "skadify finds the side that goes against the board and the way up, and places the hooks. Change anything you like.", "Download a 3MF or STL and print it."; "Everything happens in your browser. Your model is never uploaded."
56. **The Use card's answers go from light to heavy.** Owner, 2026-12-18: "'It's light and I move it around' should be on the left side. Usually things go from little to more, light to heavy." The order is "It's light and I move it around", "Things sit in it; I rarely pull at it", "I pull things out of it often"; "Not sure" stays the link under them.
57. **The "Room for a lock plug" layout goes.** Owner, 2026-12-18: "'Room for a lock plug' seems to be always the same as 'Top and bottom hooks' in my testing. Am I wrong?" Measured the same night on the three samples and the 25 parts of the orientation zoo and the hold-out set: its hooks were those of "Top and bottom hooks" on 17 parts and of "Top hooks only" on 6 (parts too short for a lower row); on 2 (a round cup, the gusset shelf) it dropped the lower hook those cards keep. Asked whether to drop it, with a card whose top hooks leave room for a plug saying so instead (the same free-room check, the lock-plug link and its untested note), and "I pull things out of it often" suggesting "Top and bottom hooks" with that line: "Drop it".
58. **The "Did you know?" tips are reworked after the lock layout goes.** Owner, 2026-12-18: "We should rework the tips after that." They still leave with the Print panel (decision 45); the rework brings them back in the guided flow, starting from their text, sources and settings as they stand before GF1's removal.
59. **Without a 3D view the tool does not go on.** Asked whether the cards should say the pick in words when the browser cannot draw the view (GF11): "if there is no 3d view, then the tool is worthless. Are you going to ask them to use DOS?" The full-page explanation of DESIGN §9.3 takes the cards' place.
60. **On a phone the hand-placement drawer is a sheet over the lower part of the screen**, its list scrolling inside, so the board above it can be tapped (GF12): "try this suggestion and I will test on the phone".
61. **Cancelling a new file's load returns to where you were** (GF13), the last part's card, since the new file never loaded: "agreed".
62. **At 320 px the header's GitHub mark may take a third row**: "accept".
63. **The 35 mm tray keeps its 12 mm corners**, so Multiboard's first card is two slots 50 mm apart (75 mm at 80): "go as recommended". Asked with it whether anything removes duplicate layouts across the three boards: nothing does. Measured on the 24 parts (the samples, the zoo, the hold-out set) on every board: the lock card duplicated another card on all 24 Skadis parts ("Top and bottom hooks" on 17, "Top hooks only" on 7); no other card on any board duplicated one. GF14 adds a rule that a card whose connectors sit where an earlier card's do is not offered.
    - Note (GF14's landing, 2026-12-19): the parts are 25, not 24 (`test/unit/fixtures.test.ts` pins them), and the lock card duplicated "Top and bottom hooks" on 17 and "Top hooks only" on 8, as decision 57's 17 / 6 / 2 has it (on its 2 it dropped the lower hook "Top and bottom hooks" keeps, so it matched "Top hooks only").
64. **The home page's summary is a `<noscript>`**: "go with <noscript>".
65. **The no-3D-view page's copy** (GF11, decision 59), put to the owner verbatim on 2026-12-19: "GF11 copy is approved". It names Chrome's and Firefox's settings for graphics acceleration, Lockdown Mode's per-site setting on iPhone, iPad and Mac, and other browsers generally; Chrome's path is from Google's community answers, not a help article.
66. **The home page's no-script summary ends with two more lines:** "skadify runs in your browser and needs JavaScript." and links to Help, Privacy and the fit test. Put to the owner on 2026-12-19 after the readable landing left them out as unapproved copy: "yes".
67. **GF17, GF18 and GF21 are fixed before 1.0** (bugs the GF1 test port found: no size question after a board change; the comparison not fitting the phone's hand-placement sheet; a later-steps chunk that failed leaving "Working…"). Owner, 2026-12-19: "fix these". GF16, GF19, GF20 and GF22 to GF26 stay queued.
68. **GF14's four choices, as recommended** (put to the owner with screenshots of the lock layout on the hooks card, in hand placement and in the comparison; "All four as recommended"): the plug information (the room line, the lock-plug link, the untested line) shows on the hooks card only after "I pull things out of it often", and in the hand-placement drawer under every layout with room; its first line is "Room for a lock plug: about 5.0 mm is free above each top hook."; the comparison's rows describe the layout as built ("Lifts off if pulled up? Yes", "Pieces to print: 1"); the non-blocking warning when a hand-moved top hook loses the room stays, for every layout with room.
69. **A "Licence" link in every footer**, opening a section on the Privacy page, rather than the full notice in the footer (asked whether the footer notice is legally needed: not for the owner's own site; under AGPL-3.0 section 5(d) a fork must keep showing the notices only if the original shows them; "link"). The section, approved verbatim: "skadify is © Jesung Park and free software: you may share and change it under the GNU Affero General Public License, version 3 only. It comes with no warranty. The licence and the source code are on GitHub. Other terms are available on request. The licences of the code skadify uses from others are in THIRD_PARTY_LICENSES.txt." Its links: the licence to `LICENSE` in the public repository, the source code to the repository, other terms to `COMMERCIAL.md`, and the site's own `THIRD_PARTY_LICENSES.txt`.
70. **The tips are reworked by a Fable agent from the repository as it stands** ("have a Fable subagent rework the tips based on the current repo state"): its proposal (which tips, their words, where they show) and screenshots of a prototype go to the owner before anything lands (GF15).
71. **The next preview push waits for GF14, the licence link and the tips** ("push after these items are done").
72. **The tips come back on the after card (GF15)** (Fable's proposal, `/tmp/PLAN-gf15.md`, with screenshots of its prototype). The owner: "1. yes 2. keep don't show -- we're not trying to piss off the user 3. why don't we add the information about skadify like the strengthened and tested skadis conectors and anything else we can boast about? 4. go with recommended"; then, on the tips about skadify, "go with 1-4".
    - Where: one tip in a small box above the after card's bar ("Saved …"): at the lower left on a desktop, the full width on a phone; "Next tip" moves on; each later download in a visit starts on the next tip.
    - × hides the tips for the visit, and "Don't show tips again" stays, stored as the old `tips: 'off'`, so an earlier visitor's choice holds.
    - The print tips: "PLA wilts in the heat", "Mind the elephant's foot", "Plastic sags, very slowly" and "Hooks can hitch a ride" unchanged; "Plastic shrinks as it cools" ends "fix it once: Spacing in Fit, or shrinkage in your slicer, not both."; "Holes print a touch small" gains a "Fit test page" link; "The top row does the work" is cut.
    - The lock-plug tip shows only when the layout as it stands leaves a plug room, not after "I pull things out of it often", first when it shows, with its link "Lock plugs to try (MakerWorld, untested by us)".
    - Four tips about skadify, approved verbatim. Skadis only: "Built to print standing up": "skadify's Skadis hook is made for printing upright, the way most parts are printed: its lip is thicker, with tiny sealed holes inside that make your slicer print it as solid walls."; "Fitted from real test prints": "The hook's width was tuned from test prints on a real Skadis board until it slid into the slot without scraping." (both cite the hook's code on GitHub). The plan check found both hook tips claim more than the record holds; the owner kept the first as approved ("Keep as approved": the sealed holes' solid walls were shown in a PrusaSlicer study, the Bambu Studio check of decision 24 still outstanding) and reworded the second to say what happened ("Say what happened"; it read "…, so it slides into the slot without scraping.", a promise for every printer from prints on the owner's X2D). Every board: "Your model never left this tab": "skadify did all of this in your browser. Nothing was uploaded, and the page blocks its own connections. The badge at the top runs a self-test that shows it." (the Privacy page); "Free and open": "skadify is free software. Anyone can read its code and rebuild the site to check it runs what the code says." (the source on GitHub). "Got another board?" was offered and not taken. No tip says the hook is stronger: the break test of decision 24 is not on record.
    - Order: the lock-plug tip when it shows, the two hook tips, heat, holes, elephant's foot, shrinkage, sagging, then the two tips about skadify.
    - Their link labels, approved ("approve the link labels"): "skadify’s hook code (GitHub)" (the hook tips' source, `src/systems/skadis.ts` on GitHub), "Privacy page" and "Source code (GitHub)".
73. **The public repository and the archive tag** (the release drafts in `/tmp/release-prep/`; the owner: "I reviewed the release prep docs -- they look good"): the description "Hang 3D-printed parts on IKEA Skadis, Multiboard or openGrid: adds the connectors in your browser, nothing uploaded.", the homepage `https://skadify.app` and the topics `3d-printing`, `skadis`, `ikea-skadis`, `pegboard`, `multiboard`, `opengrid`, `stl`, `3mf`, `privacy`, `webassembly`; the GitHub release page is `RELEASE-NOTES.md`'s 1.0.0 section plus a Download section for `skadify-dist.zip`, published as a draft first; the archive keeps one tag, `v1.0.0-private`, on the release commit, in place of HOSTING step 5's `pre-1.0.0-main dd9c7dd` (`main` has moved on with the previews). The owner created the empty public `jesung/skadify` on 2026-12-19 (HOSTING step 5d); its description, homepage and topics are not yet set.
74. **A minimize button on every guided card** (owner, 2026-12-19, on 0.9.8 on an Android phone: "On the phone for step 4 hooks, the info card 'Here's where the hooks go' covers up half my screen without any way to dismiss or minimize. We need to fix this so the user can see the model if they want."; offered A, a minimize button on every card, B, folding the hooks card's plug note, or both: "Go with A - minimize button"). Its accessible names: "Minimize this card" and "Show this card in full". On the tips, the owner asked "you're only showing tips at the download stage? It does show up for me."; told that is decision 72's place, with the other places (the download card, the Hooks drawer) adding to what covers the part, recommended to keep.
75. **The release go-ahead** (owner, 2026-12-19, after using 0.9.9 on the live site, the minimize button included: "Looks good! Let's go for the release"). The tips stay on the after card only (decision 72), as recommended; the owner raised no change. The release follows `docs/HOSTING.md` from step 1; the owner reads the clean commit's printed author and message before the push to the public repository (step 6).
76. **Beta tags are the word alone** (owner, 2027-01-01: "Don't be so verbose on the beta tag."). Every Beta sentence goes; the pill and "(Beta)" stay. Built at its strongest reading, lead default: no tag carries a sentence, so nothing in the app says why a thing is Beta; the two sentences that are not a tag's and say what was printed stand (`TODO.md`, "Beta until the owner prints", questions 1 and 3).
77. **Hooks far apart: the line is what was printed** (owner, 2027-01-01: "Raise the line to what I printed"). Asked what was printed: the vase (the wall planter sample) and the tray, both with "Top and bottom hooks"; "They fit just fine". The planter's layout is 80 mm across and 100 mm down, so the line is 80 across and 100 down, each axis alone. The release note's phrase, approved: "layouts with hooks more than 80 mm apart across or 100 mm apart down". It supersedes the 40 mm of 2026-12-25.
78. **Narrow hook widths need no tag** (owner, 2027-01-01: "If a 4.6 goes in, obviously 4.4 will go in"). 4.4 and 4.5 mm are settled. The sentence does not cover 4.9 mm, which is wider than anything printed (4.6 to 4.8): the pill beside "Adjust…" stays, without its line, until the slider ends at 4.7 (lead decision).
79. **Snug is 4.65 mm; the slider runs 4.4 to 4.7 with the defaults marked** (owner, 2027-01-01: "Only snug at 4.65. Instead change the slider scale to 4.4 - 4.7 and mark where the defaults are"). Normal 4.6 and Loose 4.5 stay. Lead defaults, told and not objected to: 0.05 mm steps, so seven stops; fit test pieces A, B, C are 4.65, 4.6, 4.5; the marks are the browser's ticks and one line, "Marks: Loose 4.5, Normal 4.6, Snug 4.65." (`TODO.md`, "Fit widths", B1 and B3).
80. **Nothing wider than was printed is offered, so the hook width's Beta tag goes** (owner, 2027-01-01: "If a 4.6 goes in, obviously 4.4 will go in", decision 78, and the slider's end at 4.7). The pill beside "Adjust…" and its id are gone. 4.8 and 4.9 mm are no longer offered; one already stored stays in use and is said, until the slider is moved (lead default; owner, 2026-12-24: "we shouldnt be auto adjusting anything without telling the user"; `TODO.md`, "Fit widths", B2).
81. **The release note gives the widths as built** (owner, 2027-01-01, of its fit-order sentence: it "needs to reflect the actual" hook widths; asked, "Yes, I meant the hook widths"; "The rest of the sentences are fine as they are"). It reads 4.5, 4.6 and 4.65 mm.
82. **A file with a note keeps stopping at the Model step, and the part can be looked at there** (owner, 2027-01-01: "Keep stopping. It should allow the user to then examine the loaded model to make sure it looks okay."). Asked (`TODO.md`, queued from L6b2a) whether a file with a note should still stop at the Model step. On an upright phone the panel covered the whole 3D view, so the second sentence was not true there. Built: while Model's panel is open the view keeps its own part of the screen (above the panel on an upright phone, left of it from 760 px of width), the part is framed in it and a drag turns it, and the card after Continue is framed as for any other file. No control and no interface text is added; which files stop is unchanged. Lead defaults for what the sentence leaves open (`TODO.md`, "Your part in view", questions 1 to 7): the phone's screen is shared 55 to 45; the desktop change is included; after Continue the next card shows the part its own way, not at the angle the user turned it to; no "Look at the model" button; a small phone on its side, and windows 700 to 759 px wide, are left as they were; nothing of the first-load budget is paid back. Built narrow by the lead's ruling on the plan's check: a view nobody has turned is fitted again on a resize only while "Your part" is open (the plan's question 4; every other card resizes as before).
83. **Of the repairs, only one that changes the shape stops a file at the Model step** (owner, 2027-01-01: "Stop only for shape-changing repairs"). Asked (`TODO.md`, queued from L6b2a) whether a file with only repair lines should stop at the Model step, as a file with a note does (decision 82). As it was put to the owner: stop, as a note does, when the repair filled holes or left triangles out (no area, too thin, repeated); go straight on when triangles were only turned to face out.
    - The condition, exactly: the repair of the file, as it was read, filled at least one hole or left out at least one triangle (`report.holesFilled > 0 || report.degenerate + report.duplicate > 0`). It is decided once, in the worker, when the file is read: the two sentences are written into the model's notes there (`io/notes.ts` `sayRepairs`), and a note stops a file already. A unit change and a body left out keep them.
    - Every line under "What skadify changed", in the order shown, and whether it stops the file:

      | line | from | stops the file |
      |---|---|---|
      | the unit line | a unit the user chose that is not the file's own | not by itself |
      | "A hole in the model’s surface was filled." / "# holes in the model’s surface were filled." | holes filled | yes, new |
      | "A triangle with no area, or repeated, was left out." / "# triangles with no area, or repeated, were left out." | triangles with no area, and repeated ones | yes, new |
      | every sentence of the reader's notes | what the reader left out, did not apply or may have cut wrong | yes, as before (decision 82) |
      | "A triangle facing inward was turned to face out." / "# triangles facing inward were turned to face out." | triangles turned | no: the file goes on by itself, as before |

    - No sentence is new or changed; the two repair sentences that stop a file moved, letter for letter, from the page to the worker.
    - Counted on the plan's spike, before this landing's two test fixtures that are made to stop (`holed`, `sliver` of `test/fixtures/gen.ts`) (2027-01-01, 59 files of the repository, each through the worker's own load, as binary STL unless it is a 3MF: the three samples, the old sample bin, 28 meshes of `test/fixtures/gen.ts`, the zoo's 19 parts and its 6 hold-out parts, the two 3MF of `test/fixtures/static/`): one stops that did not before (the triangle soup: 2 holes filled, 10 triangles left out, 2 turned); one has triangles turned only and goes on (the slab wound inside out); 57 have no repair line, the three samples among them; none that stopped before stops no longer. These are shapes made in code: how many files from CAD exports, scanners, sculpting programs or mesh reducers stop is not known (`TODO.md`, "Your part: which repairs stop, and the list again", question 3).
    - Lead defaults for what the sentence leaves open (the same section, questions 4 to 6): the turned line is the last of the list (it stood second); welded corners and points no triangle uses are not said and stop nothing (every STL has welded corners); a T-junction needle and a triangle strip's stitch triangles stop the file, because they are counted with the triangles of no area and the count cannot tell them apart.
84. **"Your part" in the step names shows the list again** (owner, 2027-01-01: "Reopening Your part shows the list again"). Asked (`TODO.md`, queued from L6b2a): the notes could not be read again after Continue; a Model opened again was the drop card.
    - Built: once the pose is confirmed ("Looks good!"), "Your part" in the step names opens Model's panel again for every file whose panel has a list (a note, a repair line, a unit the user chose), its question focused; its Continue leads to the seat card, which "Your part" opened before. For a file with no list "Your part" opens the seat card, as before.
    - Not changed: Back on the seat and pick-a-side cards, "Choose another file" and "Hang another part" still lead to the drop card with the samples and "Keep the part I have". On the seat and pick-a-side cards "Your part" is the current step and not a button.
    - No control, no interface text, no request and nothing stored is added.
    - Lead defaults for what the sentence leaves open (`TODO.md`, "Your part: which repairs stop, and the list again", questions 1 and 7 to 10): the panel opened again is the whole panel, with Units, the bodies and Replace model, so one press on Units or a body there makes every later step ask again (question 1, the first for the owner); the panel opens only for a file with a list; the list can be read again only after "Looks good!"; the panel asks "Which model do you want to hang?" and its button reads Continue, as at the first stop; the view beside it shows the part on its board with its hooks, under "Back view" and "Front view".

## Printed sideways with supports (2027-01-01)
85. **A button on the download card: "My model will be printed sideways with supports" (2027-01-01).**
    - Owner: "Actually I have printed the vase and tray. They fit just fine. So the problem is if the part is printed sideways with support." Then: "Don't try to be too \"smart\". Have a button that says my model will be printed sideways with supports".
    - Built: on the download card, a button with those words (on SKADIS only, a lead default: decision 32's narrowing is the Skadis hook's, and a slot has none). Pressed, the part is built again with its hooks (and the anti-swing feet, which are as wide) 0.4 mm narrower, 4.2 mm at Normal, and a line under the button (beside it on a wide screen) says so: "Hooks built 4.2 mm wide, 0.4 mm narrower." Pressed again, the part is built as before. skadify detects nothing about how the file lies and gives no hint. Nothing is stored, nothing is sent, no request is added. No geometry of the user's part is dropped or changed: only the width of what skadify adds.
    - It amends decision 37: the download card now names supports, in the button's own words only; the part is still written as it lies in the file, and skadify still names no print position and turns nothing. It uses decision 32's 0.4 mm (`SUPPORT_MARGIN`), which decision 37 had left unapplied at `/`.
    - Lead default (the lead's ruling on the plan's check; `TODO.md`, question 3): the button goes off when a file is loaded (a sample, a dropped file, the file chosen after "Hang another part") and when the page is loaded again; pressing "Hang another part" and loading nothing leaves it on. It stays on through everything done to the same part: Fit, Spacing, the board thickness, another arrangement, hooks placed by hand, another side or a turn, the format, the download.
    - The other lead defaults for what the two sentences leave open (`TODO.md`, "Printed sideways with supports", questions 1 to 8): the line's wording, and the same sentence in the Fit drawer; the button in the bar of the card, before "Something to adjust?", which takes 50 px of the view at 390 px wide and 65 px at 320 px from every SKADIS user, pressed or not; on a 320 × 568 phone with a board thickness that is not 5 mm and the button pressed, the last row of the thickness's warning is under the buttons; "my model" is this model, so a new file is not narrowed; the file's name and object names do not mark a narrowed download; the help page is unchanged; the wide-spacing warning is the one for the set width, pressed or not (supports make the printed hook wider than built, so the 0.4 mm is not counted as play).
    - New interface text: the button and the line, above. Now reachable: Feedback's optional detail "narrowed 0.4 mm". Gone (it never showed at `/`): "Built 4.2 mm wide: the hooks are 0.4 mm narrower for the print position you chose."

## Board thickness to 8 mm (2027-01-01)
86. **Board thickness runs 3 to 8 mm** (owner, 2027-01-01: "Raise to 8 mm").
    - Built: the thickness a SKADIS user can set, by slider or typed, runs from 3 to 8 mm (6 before). 8.01 is refused as 6.01 was: "8.01 is outside 3 to 8 mm, so it cannot be used. The thickness is still 5 mm." A value is built exactly as set; nothing is clamped, snapped or moved. Every value stored before is still valid. No request and nothing new stored.
    - Checked on the computer model only: a hook built for its own board at every 0.25 mm from 3 to 8 (and 4.82, 4.83, 5.23, 6.01, 7.83, 7.99), a wall behind, is manifold, goes in clean, seats and holds; so do the fit test's pieces at 3 and 8 mm and a hook 0.4 mm narrower (the sideways button) at 3, 6 and 8 mm. Nothing has been printed for a board that is not 5 mm.
    - Not checked, and for the owner to know: between 6 and 8 mm the underside of the hook's neck spans up to 8.3 mm unsupported when the part is printed standing (5.3 mm at the standard board, 6.3 mm at 6). No rule limits that span, and nothing in that range has been printed. The interface says nothing about it (`TODO.md`, "Board thickness to 8 mm", T7).
    - Lead defaults: 6 to 8 mm gets no line, warning or rule of its own ("Don't try to be too \"smart\""); the `boardT` cite in the code is left as it is; the slider keeps its 0.05 mm step and its track (101 stops; T6); nothing is built for a tab of an older unreleased build that drops a stored 6.01 to 8 (T2).
    - A lead default the owner has not seen (T3): at exactly 8 mm the first pop-up's button reads "Build for an 8 mm board" and the return visit's title "Still an 8 mm board?". Every other value reads "a", as before.
    - Interface text changed with the range though not named (T1): the refusal and the release note say "3 to 8 mm".
87. **The thickness pop-ups and the Board thickness release note do not say what was printed** (owner, 2027-01-01: "Remove sentence 48 and the last line of 67.").
    - Removed from both pop-ups (sentence 48): "Only 5 mm hooks have been printed and tried. Other thicknesses were checked on a computer model, at sample sizes from 3 to 6 mm." Each pop-up now shows two lines; "Measure your board first: hooks built for the wrong thickness may not go in, or may hang loose." is the last.
    - Removed from the release note (item 67's last sentence): "Checked by geometry only; no hook has been printed for a board that is not 5 mm."
    - Lead defaults (T4, T5): the same note's clause "and only 5 mm hooks have been printed and tried" goes too, since the pop-up no longer says it: "Leaving 5 mm asks first, in a pop-up: measure your board." The "(Beta)" on the fold "Board thicker or thinner than usual?" stays, and so does the Beta tags release note, which still names "a board that is not 5 mm thick" as not printed.

## Fix the readers (2027-01-02)
88. **Two files the readers refused open, and a third gets its plain words back** (owner: "Fix the readers").
    - Held to (owner): "We shouldnt drop geometry"; "we shouldnt be auto adjusting anything without telling the user"; "Don't try to be too \"smart\""; "Don't be so verbose".
    - Built, PLY: a file with no `face` and no `tristrips` element that keeps its faces under `element triangle`, `faces` or `polygon`, in an integer list named `vertex_indices` or `vertex_index`, opens, read exactly as `face` is. Before: "This file is a point cloud: it has points but no surface.", or, where the file also has an `edge` element, "This file has only lines, which have no surface."; that file now opens with the note "This file also has lines, which have no surface. They were left out."
    - Built, GLB: a file whose triangle list (a primitive's index accessor) is stored sparsely opens. Before: "This file could not be read. It may be damaged or incomplete."
    - Built, 3MF: a file whose build places an object with every triangle at a bad corner, beside an object with triangles that no build item places, is still refused, and no longer told "Every triangle in this file has a corner with no valid position, so none could be read." It gets the words it had before: "This file has no usable triangles: it has none, or each one has no area, is too thin or repeats another." / "Export the model again and check that it contains geometry." The unplaced object is not opened.
    - The lead's rulings: the three names are read only in a file with no `face` and no `tristrips`, so no file that opens today opens differently; rows that were not read take away the point cloud sentence and nothing else; the 3MF gets existing words; no interface sentence is new or changed. All of it is in the worker; no request, nothing stored.
    - Moved with the GLB fix, each "could not be read" before: a sparsely stored strip or fan of one or two corners is told "Every face or strip in this file has fewer than 3 corners…"; an index list of count 0, or one whose values are all zero, "no usable triangles…". A sparse index list whose entry indices do not rise or reach the count is still "could not be read", with the same words.
    - The release note's sentence awaits approval: "**Your part**: a PLY with no face or tristrips element that keeps its faces under the name triangle, faces or polygon now opens, and so does a GLB whose triangle list is stored sparsely."
    - Six defaults, none yet answered by the owner (`TODO.md`, "Fix the readers", R1 to R6); the default is what is built:
      - R1, not yet answered. **Two of the names in one file.** Both are read, in file order. The case: a PLY that keeps one surface twice under two of the names. Where the second element repeats the first's triangles (a `polygon` quad and a `triangle` element of the two triangles its fan gives) the repeats are left out by repair and said ("… triangles with no area, or repeated, were left out."), and the part opens single. Where it cuts the same faces another way (the quad and its two triangles on the other diagonal) nothing repeats: the file opens with the surface doubled, twice the volume, and no word said (a cube so kept: 24 triangles, volume 2,000 for 1,000, no note, the body counted solid). This is the one place a newly opened file may open wrong and unsaid. Other choices: the first element only (the second dropped unsaid), or refuse.
      - R2, not yet answered. **Which PLY names.** Exactly `triangle`, `faces`, `polygon`, with a list named `vertex_indices` or `vertex_index`. No real file was looked at: the names are the task's. (A `face` element of 0 rows beside a full `polygon` stays refused: R3.)
      - R3, not yet answered. **The names beside `face` or `tristrips`.** Not read, so a file that opens today opens the same; those rows stay unread and unsaid, as today. A `face` or `tristrips` element of 0 rows beside a full `polygon` counts as present, so that file stays refused ("no usable triangles…"): not changed, to keep the rule simple. Other choices: a new note at the Model step (a new sentence), or read them (files that open today would change).
      - R4, not yet answered. **When "point cloud" is not said.** A PLY that gives no triangle and has an unread element with rows that is one of the three names, or has any list property, gets "no usable triangles…" instead. A true point cloud with such an element (`range_grid`, a `material` with a list) loses the truer sentence, and where the faces are in the unread element "it has none" is not true. One of the three names counts whatever it holds, also rows with no property at all. Other choices: the three names only; or a new sentence.
      - R5, not yet answered. **The words for the 3MF.** "no usable triangles…", though none of its causes holds of the file: its placed triangles have a bad corner and an object is not placed. Other choices: keep "Every triangle in this file…" (untrue the other way); or a new sentence that says an object is not placed.
      - R6, not yet answered. **The release note's sentence**, above.

## Answers given while the list was built (2027-01-01, recorded 2027-01-02)
89. **What the owner approved or left as built, asked one at a time** (owner, 2027-01-01). Nothing is built for this entry; it records answers that close open questions in `TODO.md`.
    - The sentences shown for review, other than the ones changed by decisions 79 to 81 and 87: "The rest of the sentences are fine as they are".
    - The line under the Hook width slider after "None of them fit" ("All too tight? Move left, to a narrower hook. All rattle? Move right, to a wider one.") and the Hook width release note: "Both sentences are fine, keep going".
    - A GLB that names a required extension skadify does not read: "Keep opening it".
    - More hook settings in the interface: "Expose no more hook settings for now".
    - Left as built, each asked on its own and answered to leave it: the Skadis hook's unconfirmed points are covered by the weight line on the download card alone, with no tag; the thickness question gets no switch of its own beyond "Don’t ask me again on this device"; the two folds say "(Beta)" in words; a slot board's Beta pill stands on the board card only; Spacing's clearing print stays test piece H at 0 % and at a set Spacing.
    - What was printed (decision 77): the vase (the wall planter sample) and the tray, both with "Top and bottom hooks", printed upright: "They fit just fine".
