// "Did you know?" in the guided flow (owner decisions 29, 58 and 72; TODO GF15): shown on the after card by
// `ui/GuidedTips.tsx`, in the `steps` chunk. It asks nothing and adds no step.
// The printing tips come from the Print panel's (owner decision 29, removed with the panel by GF1): each was chosen for
// this product and fact-checked against the source it cites (2026-12-17), then cut shorter (owner: "The copy feels a
// bit verbose overall"). No weight, load or strength rating (DESIGN §1.2), and nothing about how to lay the part on the
// printer (owner decision 37: the slicer decides), apart from the hook tip's "upright" below.
// Since GF15:
// - "The top row does the work" is cut: it cited no source a reader can check (it rested on our own strength study),
//   and it is a claim about load.
// - "Try printing it on its side" stays cut (owner, 2026-12-17: "Once is enough"; then decision 37).
// - The shrinkage tip names Spacing in Fit, as the help page does: there is no fit step to name.
// - The fit-test tip links to the fit test page, which needs no model.
// - The lock-plug tip shows only when the layout as it stands leaves a lock plug its room, and not after the answer
//   "I pull things out of it often", whose hooks card says it (owner decision 57; "Once is enough").
// - Four tips about skadify itself, words approved verbatim (owner decision 72: "add the information about skadify
//   like the strengthened and tested skadis conectors"). The two about the Skadis hook show only for it, and cite its
//   code, since the research notes stay private (decision 51). Neither says "stronger": the break test of decision 24
//   is not on record. "Upright" names what the hook was made for (decisions 21, 23 and 24: `lipT` 4.5 and `coreHole`
//   0.3 in `src/systems/skadis.ts`), not advice: decision 37 stands. The width tip rests on decisions 30 and 32
//   (`clearW`). "Don’t show tips again" is back, stored as `tips: 'off'` under its old name (decision 72).

import { SOURCE_URL } from '../site';
import { LOCK_PLUG_URL } from './hooks';

export const TIPS_TITLE = 'Did you know?';
export const TIPS_NEXT = 'Next tip';
/** Prefix of a tip's source link; the link opens in a new tab and the app never requests it. */
export const TIPS_SOURCE = 'Source:';
/** The close button (owner, 2026-12-17: "There should be an easy way to dismiss"): hides the tips for this visit. */
export const TIPS_CLOSE = 'Hide tips';
/** Hides the tips and, while this device remembers choices, keeps them hidden (`tips: 'off'` in the settings). */
export const TIPS_NEVER = 'Don’t show tips again';
/** Shown in the tips' place when Don't show again could not be remembered (remembering off, or no storage). */
export const TIPS_NOT_REMEMBERED = 'Tips hidden for this visit. Your choices are not remembered, so they’ll be back next time.';
/** As TIPS_NOT_REMEMBERED, when remembering is on but this browser could not save (storage full or blocked). */
export const TIPS_NOT_SAVED = 'Tips hidden for this visit. This browser couldn’t save that, so they’ll be back next time.';

/** The site's own fit test page, opened in a new tab so the part stays loaded in this one. */
export const TIP_FIT_TEST_HREF = './fit-test/';
/** The site's own privacy page, opened in a new tab so the part stays loaded in this one. */
export const TIP_PRIVACY_HREF = './privacy/';
/** The Skadis hook's code, the checkable source of the two hook tips: a plain anchor the app never requests. */
export const HOOK_CODE_URL = 'https://github.com/jesung/skadify/blob/main/src/systems/skadis.ts';

export interface Tip {
  id: string;
  title: string;
  text: string;
  /** A page to read more or act, opened in a new tab. */
  link?: { label: string; href: string };
  /** The study, reference or code the tip rests on, opened in a new tab. */
  source?: { label: string; href: string };
}

const HOOK_CODE = { label: 'skadify’s hook code (GitHub)', href: HOOK_CODE_URL };

// In the order shown: this very part's plug, then the hook skadify made, then what to settle before printing, what to
// do if the print binds, what to watch afterwards, and last what skadify is.
const TIPS: readonly (Tip & { only?: 'plug' | 'hook' })[] = [
  {
    id: 'lock-plug',
    only: 'plug',
    title: 'Hooks can hitch a ride',
    text: 'Grab something off a hook and the hook can lift out too. A lock plug in the slot may help.',
    link: { label: 'Lock plugs to try (MakerWorld, untested by us)', href: LOCK_PLUG_URL },
  },
  {
    id: 'hook-upright',
    only: 'hook',
    title: 'Built to print standing up',
    text: 'skadify’s Skadis hook is made for printing upright, the way most parts are printed: its lip is thicker, with tiny sealed holes inside that make your slicer print it as solid walls.',
    source: HOOK_CODE,
  },
  {
    id: 'hook-fit',
    only: 'hook',
    title: 'Fitted from real test prints',
    text: 'The hook’s width was tuned from test prints on a real Skadis board until it slid into the slot without scraping.',
    source: HOOK_CODE,
  },
  {
    id: 'heat',
    title: 'PLA wilts in the heat',
    text: 'PLA softens not far above a hot summer day. For a garage or a sunny window, try PETG.',
    source: { label: 'Bambu Lab Wiki, PLA guide', href: 'https://wiki.bambulab.com/en/filament/pla' },
  },
  {
    id: 'holes-print-small',
    title: 'Holes print a touch small',
    text: 'Holes and slots come out a little small, and every printer differs. A fit test finds your fit.',
    link: { label: 'Fit test page', href: TIP_FIT_TEST_HREF },
    source: {
      label: 'Knoop & Schoeppner, 2017',
      href: 'https://utw10945.utweb.utexas.edu/sites/default/files/2017/Manuscripts/GeometricalAccuracyofHolesandCylindersManufa.pdf',
    },
  },
  {
    id: 'elephant-foot',
    title: 'Mind the elephant’s foot',
    text: 'The first layer squashes a little wider, which can make the fit tight. Your slicer’s elephant-foot setting or a quick trim fixes it.',
    source: { label: 'Prusa Knowledge Base', href: 'https://help.prusa3d.com/article/elephant-foot-compensation_114487' },
  },
  {
    id: 'shrinkage',
    title: 'Plastic shrinks as it cools',
    text: 'A wide part shrinks more, so what holds it at its two ends comes out a bit too close together. If it binds, fix it once: Spacing in Fit, or shrinkage in your slicer, not both.',
    source: { label: 'Bambu Lab Wiki', href: 'https://wiki.bambulab.com/en/knowledge-sharing/3d-prints-shrinkage' },
  },
  {
    id: 'creep',
    title: 'Plastic sags, very slowly',
    text: 'Under a steady load, plastic slowly sags. Check parts that always carry weight now and then.',
    source: { label: 'Waseem et al., 2020', href: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7764475/' },
  },
  {
    id: 'private',
    title: 'Your model never left this tab',
    text: 'skadify did all of this in your browser. Nothing was uploaded, and the page blocks its own connections. The badge at the top runs a self-test that shows it.',
    link: { label: 'Privacy page', href: TIP_PRIVACY_HREF },
  },
  {
    id: 'open',
    title: 'Free and open',
    text: 'skadify is free software. Anyone can read its code and rebuild the site to check it runs what the code says.',
    link: { label: 'Source code (GitHub)', href: SOURCE_URL },
  },
];

/**
 * The tips for a download, in a fixed order. `plug`: the layout as it stands leaves a lock plug its room and its
 * hooks card did not already say so; only then is the lock-plug tip among them, first. `hook`: the picked layout's
 * connector is the Skadis hook; only then are the two hook tips among them.
 */
export function tipsFor(plug: boolean, hook: boolean): readonly Tip[] {
  return TIPS.filter((t) => (t.only === 'plug' ? plug : t.only === 'hook' ? hook : true)).map(({ only: _, ...tip }) => tip);
}
