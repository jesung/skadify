# skadify roadmap

What we plan to work on, in plain words. It is a list of intentions, not a promise: there
are no dates, the order can change, and an item can be dropped if it does not hold up when
printed. What has already shipped is in [RELEASE-NOTES.md](RELEASE-NOTES.md); the detailed
work queue is in [TODO.md](TODO.md).

Ideas and votes are welcome in the repository's issues.

## Now

- **Replace the connectors a model already has.** Point at the surface that carries a model's
  own connectors (a part made for another board, or with hooks you don't want); skadify
  removes them and adds its own in their place. Finding them without being shown comes next.

## Next

- **Backing plate for irregular shapes.** A part with no flat side to mount by (a curved,
  sculpted or uneven back) gets a flat plate added behind it, and the connectors go on the
  plate.
- **More connector settings.** The hook's other sizes, and remembering them. Today you can
  change the hook width or slot fit, the spacing, and the thickness of a SKÅDIS board that
  is not the usual 5 mm (for the visit; it is not remembered yet).
- **French cleat.** A wall rail, next to SKÅDIS, Multiboard and openGrid.
- **Skadis push-in clip.** A second way to hold on to a SKÅDIS board, once it has passed
  its print test.
- **More file formats.** STEP, IGES and BREP.

## Later

- **Classic pegboard.** A pegboard with round holes.
- **Fit test cut from your own part.** A small strip of your part's back with its real
  connectors, to check the fit before printing the whole part.
- **Separate parts in one download.** Loose pieces and insert connectors laid out for
  printing.

## Not planned

- **Load or strength ratings.** skadify does not know your filament, printer or wall.
- **Uploads.** Your model never leaves your browser, and no roadmap item changes that.
