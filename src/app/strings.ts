// UI text (DESIGN §9.8): English only in v1, kept in one place for later translation.
// FROZEN since the revamp's L1 (fable-review §3): new or changed copy goes in `app/copy/<step>.ts` (see
// `app/copy/README.md`), so the wave B landings never edit this shared file. Moving a string out to a step's copy
// file is allowed; adding one here is not.
import type { Body, ModelData, Unit, UnitSuggestion, Vec3 } from '../geom/types';
import type { ErrorCode, StageName } from '../rpc/protocol';
import type { AttachMode, ConnectorDef, SuggestResult } from '../systems/types';
import type { OrientationAdvice } from '../build/apply';
import type { PlateSupports } from '../build/printOrient';
import type { Orientation } from '../export/orient';
import { slotPctLabel } from '../systems/multiconnect';
import { NEEDS_SIDE_PRINT } from './copy/printadvice';

const millimetres = new Intl.NumberFormat('en', { maximumFractionDigits: 1, useGrouping: false });

/** "100 × 20 × 60 mm": the extents along x, y and z. */
export function modelSize({ min, max }: { min: Vec3; max: Vec3 }): string {
  const extents = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  return `${extents.map((e) => millimetres.format(e)).join(' × ')} mm`;
}

export function triangleCount(n: number): string {
  return `${n.toLocaleString('en')} ${n === 1 ? 'triangle' : 'triangles'}`;
}

/** 1234567 → "1,234,567". */
export const count = (n: number): string => n.toLocaleString('en');

export const FORMAT_LABEL: Record<ModelData['format'], string> = {
  stl: 'STL',
  obj: 'OBJ',
  ply: 'PLY',
  glb: 'GLB',
  '3mf': '3MF',
  step: 'STEP',
  iges: 'IGES',
  brep: 'BREP',
};

export const STAGE_LABEL: Record<StageName, string> = {
  read: 'reading the file',
  parse: 'reading the model',
  tessellate: 'converting to a mesh',
  weld: 'joining vertices',
  repair: 'repairing the mesh',
  solid: 'checking the solid',
  proxy: 'simplifying the view',
  segment: 'finding flat areas',
  cavity: 'finding openings',
  candidates: 'finding mount faces',
  up: 'finding which way is up',
  frame: 'setting up the wall view',
  detect: 'looking for existing mounts',
  place: 'finding layouts',
  connectors: 'drawing the connectors',
  boolean: 'joining connectors to the model',
  verify: 'checking the result',
  encode: 'writing the file',
  update: 'updating the model',
};

// The status strip (§9.1).
export const STATUS_READY = 'READY';
export const statusWorking = (stage: StageName): string => `WORKING: ${STAGE_LABEL[stage]}`;
export const statusError = (message: string): string => `ERROR: ${message}`;

export const BADGE = 'Your model is never uploaded';
/** The badge on a phone, where the header's first row holds it beside the wordmark and the GitHub mark (owner decision 46). */
export const BADGE_SHORT = 'Never uploaded';
export const FOOTER = 'skadify runs entirely in your browser. Nothing you open here is uploaded.';
/** The deployed version, so the owner can see at a glance which build is live. */
export const VERSION_LINE = `Version ${__APP_VERSION__} (${__APP_COMMIT__})`;
/** The header's short version, beside the wordmark on every page (owner decision 42); VERSION_LINE is its title. */
export const VERSION_SHORT = `v${__APP_VERSION__}`;
/** The header's GitHub mark: its accessible name and tooltip. */
export const SOURCE_LINK = 'skadify on GitHub';

// The drop zone (§9.2 A). Until L6 the formats are the ones read so far.
export const DROP_TITLE = 'Drop a 3D model here or click to browse';
export const DROP_FORMATS = 'STL · 3MF · OBJ · PLY · GLB — your model never leaves this browser';
export const DROP_OVERLAY = 'Drop to open the model';
export const ACCEPT = '.stl,.3mf,.obj,.ply,.glb,.f3d,.f3z';

export const VIEWER_LOADING = 'Loading the 3D view…';
export const VIEWER_UNAVAILABLE =
  'The 3D view is unavailable: this browser did not provide WebGL 2. Everything else still works. ' +
  'Turning on hardware acceleration in the browser’s settings usually fixes this.';
export const VIEWER_FAILED = 'The 3D view could not be loaded. Reload the page to try again.';
/** The no-view page's button (owner decision 59), and its stand-in's where that page cannot load either. */
export const VIEW_RELOAD = 'Reload the page';
export const VIEWER_EMPTY = '3D view: no model loaded';

/** The 3D view's accessible name: the file, its size and its triangle count. */
export function viewerLabel(fileName: string, model: ModelData): string {
  return `3D view of ${fileName}: ${modelSize(model.bbox)}, ${triangleCount(model.mesh.indices.length / 3)}`;
}

export const MODEL_HINT = 'Drop a model to see its size and triangle count.';

export const MESH_LABEL = 'Mesh';

/** The Mesh row (§9.2 C). It reads the solid flags, which decide what later steps may do (§6.3), not the edge counts. */
export function meshState({ bodies, report }: Pick<ModelData, 'bodies' | 'report'>): string {
  if (bodies.every((body) => body.solid)) return 'Watertight ✓';
  if (report.openEdges > 0) return `Open edges: ${count(report.openEdges)}`;
  if (report.nonManifoldEdges > 0) return `Non-manifold edges: ${count(report.nonManifoldEdges)}`;
  return 'Not a closed solid';
}

// The Model step's controls and banners (§9.2 C).
export const UNIT_LABEL: Readonly<Record<Unit, string>> = { mm: 'mm', cm: 'cm', m: 'm', inch: 'inch', micron: 'µm', foot: 'ft' };
const UNIT_NAME: Readonly<Record<Unit, string>> = {
  mm: 'millimetres',
  cm: 'centimetres',
  m: 'metres',
  inch: 'inches',
  micron: 'microns',
  foot: 'feet',
};

/** The Units control's usual choices. */
export const UNIT_CHOICES: readonly Unit[] = ['mm', 'cm', 'm', 'inch'];

/**
 * The Units control's choices for a model: UNIT_CHOICES, then the applied, declared and suggested units, in
 * that order, each when it is not already listed, so choosing another unit never removes a way back.
 */
export function unitChoices({ applied, declared, suggestion }: ModelData['unit']): Unit[] {
  const choices = [...UNIT_CHOICES];
  for (const u of [applied, declared, suggestion?.unit]) if (u && !choices.includes(u)) choices.push(u);
  return choices;
}

export const UNITS_LEGEND = 'Units';
export const BODIES_LEGEND = 'Bodies to use';
export const KEEP_MM = 'Keep mm';
export const BODY_NOT_SOLID = 'not solid';
export const LAST_BODY_NOTE = 'At least one body must stay in.';

/** At most three significant digits, grouped: 3.937 → "3.94", 1234.5 → "1,230", 0.0394 → "0.0394". */
export const approx = (x: number): string => x.toLocaleString('en', { maximumSignificantDigits: 3 });

/** The unit banner's question. `L` is the model's largest extent in mm as applied (maxExtent of its bbox). */
export function unitQuestion(s: UnitSuggestion, L: number): string {
  if (s.unit === 'micron') return `${approx(L)} mm across. Is this in microns?`;
  return `Only ${approx(L)} mm across. Is this in ${UNIT_NAME[s.unit]}?`;
}

export const useUnit = (s: UnitSuggestion): string => `Use ${UNIT_NAME[s.unit]} → ${approx(s.resultingMaxExtent)} mm`;

/** The line under the Units control: where the applied unit comes from. */
export function unitSource({ declared, applied }: ModelData['unit']): string {
  if (declared === null) return applied === 'mm' ? 'Assumed: the file does not say' : 'Set here: the file does not say';
  return declared === applied ? 'Declared in the file' : `Set here: the file declares ${UNIT_LABEL[declared]}`;
}

/** The not-solid banner, over the included bodies only. */
export function notSolidMessage(bodies: readonly Body[]): string {
  const included = bodies.filter((body) => body.included);
  const open = included.filter((body) => !body.solid).length;
  if (included.length === 1) return 'This model is not a closed solid.';
  if (open === 1) return `1 of ${included.length} bodies is not a closed solid.`;
  return `${open} of ${included.length} bodies are not closed solids.`;
}

/** The proxy banner: the view's triangles and the model's, each as the Triangles row writes a count. */
export const proxyMessage = (drawn: number, total: number): string =>
  `Large model: the view shows a simplified copy of ${count(drawn)} triangles; the model has ${count(total)}.`;
export const PROXY_ACTION = 'Measurements and connectors use every triangle.';

// The Mount step (§9.2 D). L3a names the back face found, MVP1 the up and its turns; the list, pick and flip follow.
export const MOUNT_TITLE = 'Mount side';
export const MOUNT_HINT = 'Finds the side that goes against the board, and which way is up.';
export const BACK_FOUND = 'Found automatically';
/** By fit (§6.6 fit probe): what the contact has room for. Fit 0 is padSuggested. */
export const FIT_TEXT: readonly [string, string, string, string] = [
  'No room for one support on this side',
  'Room for one support',
  'Room for two supports side by side',
  'Room for two supports and a stabiliser row',
];

/** A normal within this of a model axis is named by that axis's side (degrees). */
export const SIDE_DEG = 10;
const SIDES: ReadonlyArray<readonly [Vec3, string, string]> = [
  [[0, -1, 0], 'the −Y side', '−Y'],
  [[0, 1, 0], 'the +Y side', '+Y'],
  [[-1, 0, 0], 'the −X side', '−X'],
  [[1, 0, 0], 'the +X side', '+X'],
  [[0, 0, -1], 'the bottom (−Z)', '−Z'],
  [[0, 0, 1], 'the top (+Z)', '+Z'],
];

/** The nearest axis's side of a unit normal, the first in SIDES on a tie, and whether it is beyond SIDE_DEG of it. */
function nearestSide(n: Vec3): { name: string; axis: string; slanted: boolean } {
  let [name, axisName, best] = ['', '', -Infinity];
  for (const [axis, label, short] of SIDES) {
    const d = n[0] * axis[0] + n[1] * axis[1] + n[2] * axis[2];
    if (d > best) [name, axisName, best] = [label, short, d];
  }
  return { name, axis: axisName, slanted: best < Math.cos((SIDE_DEG * Math.PI) / 180) };
}

/**
 * The side of the model a unit normal faces: the nearest axis's, the first in SIDES on a tie; beyond SIDE_DEG,
 * slanted. ±X and ±Y are named by axis, not front or rear: the view shows the model from −Y, which CAD calls the
 * front, while §6's preference order looks for the back at −Y first.
 */
export function sideName(n: Vec3): string {
  const { name, slanted } = nearestSide(n);
  return slanted ? `a slanted face near ${name}` : name;
}

/** The same side as its axis alone, for a one-line summary: '−Y', or '≈−Y' beyond SIDE_DEG. */
export function sideAxis(n: Vec3): string {
  const { axis, slanted } = nearestSide(n);
  return slanted ? `≈${axis}` : axis;
}

export const backLine = (n: Vec3): string => `Back: ${sideName(n)}`;
/** At most three significant digits, as approx writes them. */
export const contactLine = (area: number): string => `Contact ${approx(area)} mm²`;

/** The up in use (§6.7), named by the side of the model that points up as it hangs. */
export const upLine = (u: Vec3): string => `Up: ${sideName(u)}`;
/** The up controls (§9.2 D; MVP1: the 90° and 180° turns about the back normal; left and right as seen in MVP2's view from behind). */
export const TURN_LEFT = 'Turn left 90°';
export const TURN_RIGHT = 'Turn right 90°';
export const TURN_FLIP = 'Flip 180°';
export const TURNS_LABEL = 'Turn the part on the board';

// The Mount step as a confirm view (MVP2): the part shown as it will hang, the back face tinted, one question.
export const MOUNT_QUESTION = 'Is this the side that goes against the board, this way up?';
export const MOUNT_LEGEND_CONTACT = 'Teal is the side that touches the board; the arrow points up.';
export const MOUNT_LEGEND_PICK = 'To use another side, click it in the view.';
export const MOUNT_CONFIRM = 'Looks right';
export const MOUNT_CHANGE = 'Change';
export const MOUNT_PICKED = 'Chosen by you';
/** The confirmed step's one line. */
export const mountSummary = (n: Vec3, u: Vec3): string => `${backLine(n)} · ${upLine(u)}`;
/** The line over the 3D view while the Mount step asks its question. */
export const MOUNT_CANVAS_HINT = 'Drag to rotate · Click the surface that goes against the board';
/** Step 4's view toggle over the 3D view (§9.2 F): from behind the board, or the part as it hangs. */
export const VIEW_SIDE = { label: 'View', back: 'Back view', front: 'Front view' } as const;


// Onboarding (owner, 2026-12-16: "a more user-friendly onboarding guide"): the empty state's How it works panel, and
// one plain instruction line on the step the user acts on now (activeStep).
export const HOW_TITLE = 'How it works';
export const HOW_STEPS: readonly string[] = [
  'Choose your wall system',
  'Drop your model',
  'Click the side that goes against the board',
  'Pick a layout',
  'Download and print',
];
export const STEP_INSTRUCTION: Readonly<Record<1 | 2 | 3 | 4 | 5, string>> = {
  1: 'Choose the board you have and the connector. Then drop your model on the view.',
  2: 'Opening your model…',
  3: 'Click the side that goes against the board, then press Looks right.',
  4: 'Pick a layout. The orange pieces show where the connectors go.',
  5: 'Check the print line, then download.',
};

// Step 1, Wall system (§9.2 E; owner, 2026-12-16: chosen first, before any model).
export const SYSTEM_TITLE = 'Wall system';
export const SYSTEM_LABEL = 'Board';
export const NOT_YET = 'not yet available';
export const CONNECTOR_LEGEND = 'Connector';
/** How each connector goes on the board, one line (§9.2 E). */
const SLOT_LINE =
  'Slides down onto the board’s Multiconnect snaps. The slots are in a 6.5 mm plate added to the back, so the part stands 6.5 mm further out.';
export const CONNECTOR_LINE: Readonly<Record<string, string>> = {
  'skadis.hook': 'Lifts on and off, held by gravity.',
  'multiboard.slot': SLOT_LINE,
  'opengrid.slot': SLOT_LINE,
};
/** One honest line for a Beta connector with little printing behind it (owner, 2026-12-16: Multiconnect ships as Beta). */
export const UNPRINTED: Readonly<Record<string, string>> = {
  'multiboard.slot': 'Beta: the slot coupons were test-printed once on Multiboard; no part hung yet. Print the test coupons first.',
  'opengrid.slot': 'Beta: not yet test-printed on openGrid. Print the test coupons first.',
};
// Step 1's Slot fit (owner, 2026-12-16: "give the user the ability to change settings via slider/text box").
export const SLOT_FIT_LABEL = 'Slot fit';
export const SLOT_FIT_RESET = 'Reset';
export { SLOT_FIT_HELP } from './copy/fittest';
export { slotPctLabel };
/** The box's text for a percent: what a user types back ("-1", "2.5"). */
export const slotPctText = (pct: number): string => String(pct);
export const slotOpeningLine = (mm: number): string => `Opening ${mm.toFixed(2)} mm`;
/** The slider's aria-valuetext. */
export const slotFitValueText = (pct: number, mm: number): string => `${slotPctLabel(pct)}, opening ${mm.toFixed(2)} mm`;
export const BETA = 'Beta';
export const ATTACH_LEGEND = 'How it is attached';
export const ATTACH_LABEL: Readonly<Record<AttachMode, string>> = {
  fused: 'Printed on the part',
  insert: 'Printed separately, glued in',
  cut: 'Cut into the part',
  backer: 'On a backing plate',
};
export const PRINT_ADVICE_LABEL = 'Printing:';

/**
 * The attach line of a connector (§9.2 E): with one mode, a sentence; with more, the Segmented's options, Auto first
 * and labelled with the mode it resolved to (`resolved`, the last layouts' attach, else the first mode).
 */
export function attachOptions(def: Pick<ConnectorDef, 'attach'>, resolved: AttachMode | null): { only: string } | { options: Array<{ value: AttachMode | 'auto'; label: string }> } {
  const [first] = def.attach;
  if (def.attach.length <= 1) return { only: `Attached: ${first ? ATTACH_LABEL[first] : ''}` };
  const shown = resolved && def.attach.includes(resolved) ? resolved : (first as AttachMode);
  return { options: [{ value: 'auto', label: `Auto (${ATTACH_LABEL[shown]})` }, ...def.attach.map((m) => ({ value: m, label: ATTACH_LABEL[m] }))] };
}

// Step 4, Placement (§9.2 F).
export const PLACEMENT_TITLE = 'Placement';
export const PLACEMENT_HINT = 'Suggests where the connectors go, once the side is confirmed.';
export const PLACE_FINDING = 'Finding layouts…';
export const PLACE_STOPPED = 'Finding layouts stopped.';
export const PLACE_RETRY = 'Find layouts';
export const SUGGESTIONS_LEGEND = 'Layouts';
export const PREVIEW_STOPPED = 'The connectors of this layout were not drawn.';
export const PREVIEW_RETRY = 'Draw the connectors';
export const layoutsLine = (n: number): string => (n === 1 ? '1 layout fits' : `${n} layouts fit`);
export const NO_LAYOUT = 'No layout fits this side.';
export const stabilityLabel = (k: number): string => `Steadiness ${k} of 3`;
/** Why no layout fits, in plain words (§6.8's failures). `connector` is the connector's name. */
export function failureLine(failure: NonNullable<SuggestResult['failure']>, connector: string): string {
  const d = failure.detail;
  switch (failure.reason) {
    case 'too-small':
      return `The flat side is ${approx(d.contactW ?? 0)} × ${approx(d.contactH ?? 0)} mm; a ${connector} needs ${approx(d.needW ?? 0)} × ${approx(d.needH ?? 0)} mm.`;
    case 'no-contact':
      return 'Nothing on this side sits flat against the board.';
    case 'too-thin':
      return 'The part is too thin here for the connector.';
    case 'too-low':
      return `The part is too low here for a ${connector} above the print bed: as the file prints, it would reach below the bottom of the part.`;
  }
}

/** What to try after a failure: the search's own `try`, else another side. */
export function tryLine(failure: NonNullable<SuggestResult['failure']>, connectorName: (id: string) => string): string {
  const t = failure.try;
  if (t?.attach) return `Try ${ATTACH_LABEL[t.attach].toLowerCase()}, in step 1.`;
  if (t?.connectorId) return `Try the ${connectorName(t.connectorId)}, in step 1.`;
  return 'Try another side: press Change in step 3 and click a larger flat side of the part.';
}

/** Each warning code the search gives (§6.8), in plain words. */
export const WARNING_TEXT: Readonly<Record<string, string>> = {
  'single-pivot': 'Hangs from one point, so it can swing.',
  'lever-high': 'Sticks out far for its height: the connectors carry a strong lever.',
  'com-above-hooks': 'Its weight sits above the connectors, so it can tip forward.',
  'rear-space': 'Needs more room behind the board than is set.',
  'wider-than-board': 'Wider than the narrowest board (36 cm).',
  'needs-side-print': NEEDS_SIDE_PRINT,
};
/** Warnings the same on every card of a mount: step 5 says them once, from the build (§6.8 step 7), not each card. */
export const NOT_ON_CARDS: readonly string[] = ['needs-side-print'];

export const F3D_FIGURE_ALT =
  'Three steps: in Fusion, open the File menu and choose Export; in the Export dialog, set the type to 3MF ' +
  'and click Export; then drop the saved .3mf file here.';

// The fit-test copy (§7.7) moved to copy/fittest.ts (owner decision 22); re-exported for the files that import it here.
export { COUPONS, couponText } from './copy/fittest';

// Step 5, Export (§9.2 G; L5a2).
export const EXPORT_TITLE = 'Export';
export const EXPORT_HINT = 'Pick a layout to download the part with its connectors.';
/** Why a build failed, in plain words (§9.2 G); the codes not named here read as describeError says. */
export const BUILD_FAILURE: Readonly<Partial<Record<ErrorCode, string>>> = {
  'not-solid':
    'This part has gaps in its surface, so the connectors cannot be joined to it. Close the gaps in the program that made it, then load it again.',
  'boolean-failed': 'The connectors could not be joined to the part. Try another layout.',
  'connector-detached': 'A connector of this layout does not touch the part. Try another layout.',
};
export const ORIENTATION_LEGEND = 'Orientation';
export const ORIENTATION_LABEL: Readonly<Record<'auto' | 'original' | 'on-side' | 'as-hung', string>> = {
  auto: 'Auto',
  original: 'As in your file',
  'on-side': 'On its side',
  'as-hung': 'As hung',
};
export const PRINT_AS_IS = 'Prints well as it stands.';
/**
 * How a backer plate prints (§7.3, §6.12): on a bed-face back as in the file, standing, on top of a part lying on its
 * front, or another way. Step 1's printAdvice (multiconnect.ts) names the same three ways with no supports.
 */
export const PLATE_LINE: Readonly<Record<PlateSupports, string>> = {
  under: 'The part prints on its backing plate, which covers its back: no supports.',
  standing: 'The backing plate prints standing; its 45° lower edge needs no supports.',
  'on-front': 'The part prints on its front with the backing plate on top, slots facing up: no supports.',
  supports: 'Printed this way, the backing plate’s edges overhang and need supports; supports inside its slots are hard to clear.',
};
export const PRINT_TURNED = 'The file is turned for printing.';
export const PLATE_ONLY = '“Supports on build plate only” is enough: nothing stands between the bed and them.';
export const NOT_PLATE_ONLY = 'Supports from the build plate alone may not reach them all.';
/**
 * The print line (§6.12; P2, owner, 2026-12-16, "Just leave it as supports for now"): what the connectors need in the
 * orientation the file downloads in. Every fused piece stands out of the part, so it needs supports either way; the
 * line says where, whether the build plate alone reaches them, and the recommended orientation when it is another.
 * null when nothing applies.
 */
export function printLine(
  o: Pick<OrientationAdvice, 'recommend' | 'supports' | 'tabs'> & Partial<Pick<OrientationAdvice, 'plate'>>,
  resolved: Orientation,
): string | null {
  const plate = o.plate?.[resolved];
  if (plate) return [resolved === 'original' ? null : PRINT_TURNED, PLATE_LINE[plate]].filter((t) => t !== null).join(' ');
  const s = o.supports[resolved];
  if (s === null) return resolved === 'original' ? PRINT_AS_IS : null;
  const need =
    s === 'flat' || s === 'flat-plate'
      ? `The hooks lie flat, their strongest way, but stand out from the part: they${o.tabs ? ' and the tabs' : ''} need supports under them.`
      : s === 'standing'
        ? 'The hooks print standing, so they need supports.'
        : `The hooks print standing, so their lips${o.tabs ? ' and the tabs’ undersides' : ''} need supports.`;
  const where = s === 'flat-plate' || s === 'hung-plate' ? PLATE_ONLY : s === 'standing' ? null : NOT_PLATE_ONLY;
  const other = o.recommend !== null && o.recommend !== resolved ? `Printed “${ORIENTATION_LABEL[o.recommend]}”, they are stronger.` : null;
  return [resolved === 'original' ? null : PRINT_TURNED, need, where, other].filter((t) => t !== null).join(' ');
}
export const AUTO_ORIGINAL = 'Auto: as in your file.';
export const AUTO_TURNED = 'It is turned on its side.';
export const KEEP_ORIGINAL = 'Keep original orientation';
export const EXPORT_FORMAT_LABEL: Readonly<Record<'3mf-merged' | 'stl', string>> = { '3mf-merged': '3MF', stl: 'STL' };
export const FILE_LABEL = 'File:';
export const DOWNLOAD = 'Download';
/** CT row 8 (lead default; the owner can drop it). */
export const WEIGHT_UNTESTED = 'skadify has not tested how much weight this holds. Test it with something that can fall.';
export const COUPONS_FIRST = 'Not sure of the fit? Print the test coupons first.';

// Feedback (§9.11, F1): a pre-filled GitHub issue the user reviews and submits. Nothing is sent by the page.
export const FEEDBACK_BUTTON = 'Feedback';
export const FEEDBACK_TITLE = 'Send feedback';
export const FEEDBACK_TITLE_PREFIX = 'Feedback: ';
export const FEEDBACK_TITLE_EMPTY = 'Feedback';
export const FEEDBACK_PLAIN =
  'Nothing is sent by skadify. Your browser opens GitHub with this text in a new tab, and you choose whether to submit it. You need a GitHub account.';
export const FEEDBACK_WHAT_IS_SENT =
  'Opening GitHub sends this text to GitHub. Submitting it there makes it a public issue under your GitHub account.';
export const FEEDBACK_COMMENT_LABEL = 'Your comment';
export const FEEDBACK_COMMENT_HINT = 'What worked, what did not, what you wished for. It is added to the text below.';
export const FEEDBACK_PREVIEW_LABEL = 'This is the text that will be filled in';
export const FEEDBACK_FILE_NAME_LABEL = 'Include the file name';
export const FEEDBACK_CUT = 'Your comment was shortened to keep the link short.';
export const FEEDBACK_OPEN = 'Open GitHub';
export const FEEDBACK_CANCEL = 'Cancel';
export const FEEDBACK_NEVER = 'The model, its sizes and its shape are never part of this text.';
/** The lines of the pre-filled body, in order. */
export const FEEDBACK_LINES = {
  version: 'skadify',
  wallSystem: 'Wall system',
  connector: 'Connector',
  slotFit: 'Slot fit',
  layout: 'Layout',
  format: 'Export format',
  orientation: 'Orientation',
  hooks: 'Hooks',
  fileName: 'File name',
} as const;
/** The Hooks line of Feedback while the shown build is narrower (§6.12). */
export const feedbackNarrowed = (margin: number): string => `narrowed ${Number(margin.toFixed(2))} mm`;

// Collapsed steps (owner, 2026-12-16: "the side bar should minimize as the user goes through the flow"): the one-line
// summary each decided step shows beside its title (§9.1).
export const STEP_CHECK = 'Check';
/** Step 1: the connector, and how it is attached when it can be attached more than one way. */
export const wallSummary = (connector: string, attach: string | null, slotPct = 0): string =>
  [connector, attach, slotPct !== 0 ? `${SLOT_FIT_LABEL} ${slotPctLabel(slotPct)}` : null].filter((p) => p !== null).join(' · ');
/** Step 2: the file, its bodies (included of all when some are left out) and the unit applied. */
export function modelSummary(fileName: string, included: number, bodies: number, unit: Unit): string {
  const counted = included === bodies ? `${count(bodies)} ${bodies === 1 ? 'body' : 'bodies'}` : `${count(included)} of ${count(bodies)} bodies`;
  return `${fileName} · ${counted} · ${UNIT_LABEL[unit]}`;
}
/** Step 3: the back's side and the up's, by axis. */
export const mountShort = (n: Vec3, u: Vec3): string => `Back ${sideAxis(n)} · up ${sideAxis(u)}`;
export const MOUNT_UNCONFIRMED = 'Not confirmed';
/** Step 4: the chosen card's rank, first so a cut-off line still says there are others, and its label. */
export const placementSummary = (label: string, rank: number, n: number): string => `${rank} of ${n} · ${label}`;
export const NO_LAYOUT_SHORT = 'No layout fits';
/** Step 5: what Download writes. */
export const exportSummary = (format: string, orientation: string): string => `${format} · ${orientation}`;
export const EXPORT_STOPPED_SHORT = 'Stopped';
export const EXPORT_FAILED_SHORT = 'Not built';
