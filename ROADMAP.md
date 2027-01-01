# skadify roadmap

What we plan to work on, in plain words. It is a list of intentions, not a promise: there
are no dates, the order can change, and an item can be dropped if it does not hold up when
printed. What has already shipped is in [RELEASE-NOTES.md](RELEASE-NOTES.md); the detailed
work queue is in [TODO.md](TODO.md).

Ideas and votes are welcome in the repository's issues.

## Now

- **Find and replace every connector skadify makes.** Today skadify finds SKÅDIS-style hooks,
  a single hook and hooks that are off the board's grid among them, and a plate with
  Multiconnect slots on a part's back (the slot of Multiboard and openGrid). It shows them
  in red, asks, removes them and adds its own in their place; for any other connector you
  point at the surface it stands on. Slots cut into a part's own wall are left as they are.

## Next

- **Backing plate for irregular shapes.** A part with no flat side to mount by (a curved,
  sculpted or uneven back) gets a flat plate added behind it, and the connectors go on the
  plate.
- **More connector settings.** A connector's depth, for a board thicker or thinner than
  the standard one. Today you can change the hook width or slot fit, and the spacing.
- **French cleat.** A wall rail, next to SKÅDIS, Multiboard and openGrid.
- **Skadis push-in clip.** A second way to hold on to a SKÅDIS board, once it has passed
  its print test.
- **More file formats.** STEP, IGES and BREP, and PLY and GLB.

## Later

- **Classic pegboard.** A pegboard with round holes.
- **Fit test cut from your own part.** A small strip of your part's back with its real
  connectors, to check the fit before printing the whole part.
- **Separate parts in one download.** Loose pieces and insert connectors laid out for
  printing.

## Not planned

- **Load or strength ratings.** skadify does not know your filament, printer or wall.
- **Uploads.** Your model never leaves your browser, and no roadmap item changes that.
