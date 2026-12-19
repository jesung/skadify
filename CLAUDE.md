# skadify

Browser-based tool that takes a 3D model, finds the surface to mount it
by, orients it, and adds pegboard/wall-system connectors (IKEA Skadis
hooks and clips, and other popular mounting systems).

Non-negotiable: **all processing happens in the browser.** No model,
mesh, file, thumbnail, measurement or any other derivative of a user's
model is ever sent to a server — not ours, not a third party's. The
site is static files; there is no backend, no analytics, no telemetry,
no CDN fetches at runtime. A change that adds any network request
other than loading the site's own static assets is a defect, and the
Content-Security-Policy and the e2e no-upload test exist to catch it.

The working loop is mergereceipt's — see below.

@AGENTS.md
