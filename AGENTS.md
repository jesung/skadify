<!-- mergereceipt docs v1.1.0 — tool-owned span; edits here are overwritten by `mergereceipt init --refresh-docs` -->
## MergeReceipt

This repo runs mergereceipt: work by one model, checked by another.
Run `mergereceipt status` first — it orients (queue, unchecked work).
Whether a change needs a check is your call, and declining is normal:
a basic change lands `mergereceipt land <id> --unchecked "<short
why>"`, the reason sized to the diff — four words for a typo fix.
For scoped work the checker's leverage is highest before code
exists: write PLAN.md and run `mergereceipt check PLAN.md` first. It
ends `verdict: build` (go ahead) or `verdict: revise` (change the
plan, then check it again); a finding you reject is one line under
the plan's `## Settled` (what — why not).
Before committing substantive work: `mergereceipt check` (it
carries the file this landing's plan check reviewed, as it stands).
It ends `verdict: land` or `verdict: fix`. Route every finding:

- a defect the diff introduces: fix it;
- pre-existing or out of scope: queue it rather than fix it in this
  diff, unless leaving it is worse (a security hole, or something
  this diff depends on);
- not worth a queue line: one list item under the plan's
  `## Declined` (what — why) — `land` copies those items onto the
  receipt from the plan the bound check saw;
- wrong: one line under the plan's `## Settled`.

On `verdict: land`, stop checking and land. Notes go to the
queue or a decline, are dropped, or get a trivial fix landed with
`--stale-ok "<why>"`; if the change is more than trivial, check again.
Ten checks on one landing means the item is too big or the loop is
spinning: stop checking and tell the user, who decides whether to
land what stands or split it.
To land: `mergereceipt land <id>` (`--stale-ok "<why>"` when fixing
findings moved the diff), then commit with the staged receipt.
When you reliably know your own model, pass it on every check and
land as `--worker-name vendor/model`, spelled the same way each time;
never guess it.
Never run `mergereceipt audit` unprompted — it belongs to the user.
`mergereceipt <command> --help` lists each command's flags.
<!-- /mergereceipt docs -->
