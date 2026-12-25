<!-- The rules are in CONTRIBUTING.md. Open an issue before a large change. -->

## What changed and why

<!-- A few plain sentences. Name the TODO.md item or the issue it answers. -->

## How it was checked

- [ ] `npm run check` passes (typecheck, unit tests, build, end-to-end).
- [ ] Anything touching privacy was checked with `npm run build` and `npm run preview`, not `npm run dev`.

## What every change must keep

- [ ] All processing stays in the browser: no new network request other than the site's own static files, no analytics script, no remote font, no other third-party asset.

## Work that is not yours

<!-- "None", or: where it comes from and under which licence. Third-party connector and
     board designs contribute numbers only, one line per number with its source and
     evidence grade (CONTRIBUTING.md). -->

## Contributor agreement

- [ ] Every author of these commits has signed [CLA.md](https://github.com/jesung/skadify/blob/main/CLA.md), or will reply to the workflow's comment on this pull request.
