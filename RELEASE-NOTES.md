# Release notes

## Unreleased

- **Your part**: reads PLY and GLB files too, next to STL, 3MF and OBJ. A GLB compressed with Draco or meshopt is not
  read: export it again without compression. PLY triangle strips, and GLB copies (instancing) and sparse position
  data, are now read. The separate limit on the number of points in a PLY or GLB is gone; the limits of 400 MB and 5
  million triangles stay. Instead, skadify estimates how much memory a PLY or GLB inside those limits needs to open,
  going by what the browser reports about the device. Where the browser reports 16 GB or less and the estimate is over
  what skadify can count on, the file is refused and the message says how much; this includes some files that would
  fit, for instance in an older Chrome on a large machine. Where the browser reports the most it can (24 GB or more),
  or nothing at all (Firefox, Safari), skadify asks instead: it says about how much memory the file may need and that
  the browser may close the tab without a message if the device has less, and opens the file if you choose to.
- **Your part**: a PLY with no face or tristrips element that keeps its faces under the name triangle, faces or
  polygon now opens, and so does a GLB whose triangle list is stored sparsely.
- **Your part**: an OBJ or PLY face with four or more corners and an inward corner (an L, an arrowhead) is now cut
  into triangles that stay inside the face. Before, every such face was cut from its first corner, which could lay a
  triangle across the notch. A face that is cut right from its first corner is read exactly as before. Two corners in
  a row at one position are read as one corner. A face skadify can find no right cut for (one that crosses itself,
  for the most part) is still cut from its first corner, and the Model step now says how many. A face that crosses
  itself may be cut differently from before, and is not read right either way. A single face with tens of thousands
  of corners can take about 20 seconds, and a larger one much longer; Cancel works where Cancel is shown.
- **Your part**: when a file holds something skadify leaves out, does not apply, or cuts in a way that may be wrong,
  the Model step now opens and says so before you go on: in a PLY, lines, and faces or strips with fewer than 3
  corners; in a GLB, lines and points, strips or fans with fewer than 3 corners, a second scene with objects in it, a
  rig, shape keys that are switched on, animation for the part, and glTF features skadify does not read, by name; in a
  PLY or OBJ, a face with four or more corners that skadify could not cut and so cut from its first corner; in a file
  of any type, triangles with a corner that has no valid position. Such a file used to go on by itself; now you press
  Continue.
- **Your part**: when a file stops at the Model step, the part now stays in view while the panel is open: above the
  list on a phone held upright, and beside it on a desktop. You can turn it and look at it before you press Continue.
- **Your part**: when skadify fills a hole in a file's surface, or leaves out a triangle that has no area or is
  repeated, the Model step now opens and says so before you go on. A file whose triangles were only turned to face out
  goes on by itself, as before.
- **Your part**: once you have confirmed how the part hangs, pressing "Your part" in the step names shows the Model
  panel again, with the list of what skadify changed, for any file that has one.
- **Your part**: when skadify cannot open a PLY or GLB, it now says why where it knows: a point cloud, a file of only
  lines, a GLB that keeps its geometry in another file or is compressed with Draco or meshopt, a .gltf file, more
  triangles or parts than it reads, or glTF features it does not read, by name.
- **Board thickness** (SKÅDIS): for a board that is not the usual 5 mm, set its thickness, from 3 to 8 mm, under
  "Hooks too tight or loose" on the download card, below Spacing. The hooks are built to reach that far behind the
  board, and the fit test downloaded there is built for it too. The value you type or slide to is used only when you
  press "Use 4 mm" (or Enter), exactly as typed, to 0.01 mm; a value that cannot be used (not a number, outside 3 to
  8 mm, more than two decimals) is not changed for you: the line under the box says why. Leaving 5 mm asks first, in a
  pop-up: measure your board. The hooks card, the download card, Fit and the fit test then say "Not the standard board:
  built for a board 4 mm thick." It is remembered on this device with your other choices (named "board thickness",
  listed on the Privacy page, gone with Forget) and is in use, and said, on your next visit; Reset goes back to 5 mm. On
  your next visit it asks once whether your board is still that thick. “Don’t ask me again on this device” turns that
  question off until you change the thickness or press Forget. The fit test on the fit-test page is still for a 5 mm
  board.
- **Fit**: on a SKADIS board the three fit choices now read Loose, Normal, Snug, in the order of the hook width
  beside them (4.5, 4.6 and 4.65 mm), as the Hook width slider already ran. Slot boards keep Snug, Normal, Loose, the
  order of their Slot fit percent.
- **Hook width** (SKÅDIS): Snug and fit test piece A are now 4.65 mm (4.7 before, and in a set already printed). The
  slider runs from 4.4 to 4.7 mm with Loose, Normal and Snug marked; a wider width already set stays until you move
  it.
- **Beta tags**: what skadify builds but nobody has printed and tried yet is marked Beta: a board that is not 5 mm
  thick, Spacing, layouts with hooks more than 80 mm apart across or 100 mm apart down, and the slot boards. Nothing
  is switched off and nothing is built differently.
- **Download** (SKADIS): a new button, “My model will be printed sideways with supports”. Press it and the part is
  built again with its hooks 0.4 mm narrower (4.2 mm at Normal); the card says so. Press it again to go back. Nothing
  is remembered.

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
