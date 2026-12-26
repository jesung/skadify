# Release notes

## 1.1.0

- **Replace the connectors a part came with.** skadify notices the SKÅDIS-style connectors a part already has. When
  it is sure of them it asks whether to take them off first; when it is not, it says so where it shows how the part
  hangs. "Show what would come off" marks them in red, and nothing is removed until you press "Remove them". The side
  they stood on then goes on the board, if new connectors fit there. For any other kind of connector, point at the
  surface they stand on. A plate with Multiconnect slots on a part's back, such as the one skadify adds, is offered
  the same way where it can be cut off cleanly. Where the old connectors' lips show which way they hung, the part is
  shown that way up. Beta.

## 1.0.0

The first public release of skadify, at skadify.app.

**What it does.** You drop a 3D model, and skadify adds connectors so the part hangs on a wall board, then gives you a
file to print. Everything happens in your browser.

**Boards.** IKEA SKÅDIS (Skadis-compatible hooks), and Multiboard and openGrid (Multiconnect-compatible slots, marked
Beta). skadify is not affiliated with IKEA, Multiboard or openGrid.

**How it goes.** Board, Your part, Use (Skadis only), Hooks and Download. skadify makes each choice it can and shows
it on your part: "Looks good!" goes on, "No, this isn't right" changes it, and Back goes back a card. The button at
the top right of a card shrinks it to its title, to see more of your part.

- **Your part**: reads STL, 3MF and OBJ, up to 5 million triangles, or try one of three sample models (a wall
  planter, a headphone hanger and a tray). It repairs small mesh faults, checks each body is a closed solid, and asks
  about the unit when the file does not say and the size looks wrong. Then it suggests which way is up and the side
  that goes against the board. For a part with an opening, such as a tray, a bin or a cup, skadify first finds which
  way it opens, keeps the opening facing up, and suggests a wall to hang it by, not the floor. For other parts it
  usually suggests the largest flat side. When two answers are equally good it still suggests the first. To change
  it, click another side and rotate the part 90° or turn it upside down. An open-front cubby looks like a bin and is
  suggested as one; click its closed back panel instead.
- **Hooks**: skadify picks a layout for your Use answer and shows it. "No, this isn't right" shows the others, or lets
  you add, move or remove hooks by hand, with Undo; the hand-placement drawer shows the filament the connectors add,
  in grams. With a mouse or the keyboard, pointing at a hook in its list rings it in the view; the mouse over a hook
  in the view shades its row.
- **Download**: your part as it lies in your file, with its connectors, as 3MF or STL. Your slicer decides how to
  print it.
- **Fit**: not asked. skadify uses Normal, or the fit remembered for your board (from a fit test or an earlier visit).
  "Hooks too tight or loose" on the download card ("Slots too tight or loose" on slot boards) opens it: Snug, Normal
  or Loose, with a spacing correction for prints that shrink, and a slot fit setting for Multiconnect slots.

**A part with gaps.** A model whose only body is not a closed solid gets no connectors and no download. In a model
with several bodies, connectors go only on the closed bodies, and a body with gaps is written to the file as it is.

**Fit test.** The fit-test page makes a set of small test pieces with raised letters, so you can check the fit on
your own printer and board before printing the whole part.

**Did you know?** After a download, a short tip shows above the buttons: printing tips with their sources, and a
few things about skadify. "Next tip" moves on; × hides them for the visit, and "Don't show tips again" is remembered
on this device.

**Remembered choices.** Your board, fit, Use answer and whether you hid the tips are kept in this browser's storage
on your device, never sent anywhere. "Forget now" deletes them. The privacy page has a switch to stop remembering.
Stored choices are deleted the next time you open skadify 12 months or more after the last change.

**Phones.** Laid out for phones with touch, as well as for desktops.

**Without JavaScript.** The help and privacy pages read in full without JavaScript, and the home page says what
skadify is and that it needs JavaScript.

**Needs 3D graphics.** skadify needs the browser's 3D graphics (WebGL 2). Where it has none, the page says how to turn
them on in Chrome, Firefox and Safari's Lockdown Mode instead of going on without a view.

**Privacy.** Your model is never uploaded. The site is static files with no backend, no analytics script and no
third-party requests. Its Content-Security-Policy (`connect-src 'none'`) makes the browser block every connection
(fetch, XHR, WebSocket) the page or its workers try to open; the site's own scripts, images and links still load.
The privacy badge in the app's header runs a self-test in your own browser, and the privacy page explains what the
host sees.

**Version, source and licence.** The header shows the version beside the name on every page and at every step
(point at it for the commit it was built from), and a GitHub mark links to the source code. skadify is free software
under the GNU AGPL-3.0-only: the Licence link at the foot of every page opens the licence notice on the privacy page,
with links to the licence, the source, other terms and the third-party licences.

skadify makes no load or strength rating: check how your print holds before trusting it with anything that matters.
