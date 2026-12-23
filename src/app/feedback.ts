// The Feedback dialog's text and link (DESIGN §9.11, F1). The only data that can reach the link is what this input type
// holds: names the user chose and the app's version. Nothing measured from a model has a field here, and the layout is
// the pattern's name, never the suggestion's label (which carries the hook spans in mm).
import { ISSUES_URL } from './site';
import { EXPORT_FORMAT_LABEL, FEEDBACK_LINES, feedbackNarrowed, FEEDBACK_TITLE_EMPTY, FEEDBACK_TITLE_PREFIX, ORIENTATION_LABEL, slotPctLabel } from './strings';
import { hasSlotFit } from './slotFit';
import { BOARD_T, setBoardT } from './boardThickness';
import { SPACING_LABEL } from './copy/spacing';
import { spacingLabel } from '../systems/spacing';
import type { AppState } from './store';
import { connectorOf, systemOf } from '../systems/registry';

/** What the preview shows besides the comment; each field is absent until it exists. */
export interface FeedbackContext {
  wallSystem?: string;
  connector?: string;
  /** Step 1's Slot fit, set only when it is not 0 % (Multiboard / openGrid). */
  slotFit?: string;
  /** Fit's Spacing, set only when it is not 0 % (owner decisions 19, 20). */
  spacing?: string;
  /** The SKADIS board thickness the user set, when it is not the usual (L4c1): a number they typed, not one measured. */
  boardThickness?: string;
  layout?: string;
  format?: string;
  orientation?: string;
  /** Set only while the shown build's hooks are narrower than set (§6.12). */
  hooks?: string;
}

export interface FeedbackInput extends FeedbackContext {
  version: string;
  /** Present only when the user ticked "Include the file name". */
  fileName?: string;
  comment: string;
}

export interface Feedback {
  title: string;
  body: string;
  url: string;
  /** The comment was shortened to keep the link short. */
  cut: boolean;
}

/** A link of this length opens everywhere; a longer comment is cut (by code point) and the preview says so. */
export const MAX_URL_LENGTH = 6000;
const TITLE_MAX = 60;

const titleOf = (comment: string): string => {
  const first = [...(comment.trim().split(/\r?\n/)[0] ?? '')];
  const short = first.length > TITLE_MAX ? `${first.slice(0, TITLE_MAX - 1).join('')}…` : first.join('');
  return short === '' ? FEEDBACK_TITLE_EMPTY : `${FEEDBACK_TITLE_PREFIX}${short}`;
};

const detailLines = (input: FeedbackInput): string[] => {
  const lines = [`${FEEDBACK_LINES.version}: ${input.version}`];
  const optional: ReadonlyArray<readonly [string, string | undefined]> = [
    [FEEDBACK_LINES.wallSystem, input.wallSystem],
    [FEEDBACK_LINES.connector, input.connector],
    [FEEDBACK_LINES.slotFit, input.slotFit],
    [SPACING_LABEL, input.spacing],
    [BOARD_T.label, input.boardThickness],
    [FEEDBACK_LINES.layout, input.layout],
    [FEEDBACK_LINES.format, input.format],
    [FEEDBACK_LINES.orientation, input.orientation],
    [FEEDBACK_LINES.hooks, input.hooks],
    [FEEDBACK_LINES.fileName, input.fileName],
  ];
  for (const [label, value] of optional) if (value !== undefined && value !== '') lines.push(`${label}: ${value}`);
  return lines;
};

const compose = (input: FeedbackInput, comment: string): Feedback => {
  const comment0 = comment.trim();
  const body = `${comment0 === '' ? '' : `${comment0}\n\n`}---\n${detailLines(input).join('\n')}`;
  const title = titleOf(comment0);
  const url = new URL(ISSUES_URL);
  url.searchParams.set('title', title);
  url.searchParams.set('body', body);
  return { title, body, url: url.toString(), cut: false };
};

/** The title, body and link for a new issue. The comment is shortened, whole code points at a time, to fit MAX_URL_LENGTH. */
export function buildFeedback(input: FeedbackInput): Feedback {
  let points = [...input.comment];
  let out = compose(input, points.join(''));
  if (out.url.length <= MAX_URL_LENGTH) return out;
  while (points.length > 0 && out.url.length > MAX_URL_LENGTH) {
    points = points.slice(0, Math.floor(points.length * 0.9));
    out = compose(input, points.join(''));
  }
  return { ...out, cut: true };
}

/** What the dialog shows for the current state: the names the user chose, once they exist. */
export function feedbackContext(state: Pick<AppState, 'choice' | 'place' | 'exportFormat' | 'orientation'> & Partial<Pick<AppState, 'spacing' | 'boardT'>>): FeedbackContext {
  const { choice, place, spacing = 0 } = state;
  const thick = setBoardT(choice.system, state.boardT ?? null);
  const system = systemOf(choice.system);
  const suggestion = place?.result.suggestions[place.selected];
  const connectorId = choice.connector !== 'auto' ? choice.connector : (suggestion?.placement.connectorId ?? null);
  const connector = system && connectorId !== null ? connectorOf(system, connectorId) : undefined;
  const pattern = suggestion && system ? connector?.patterns.find((p) => p.id === suggestion.patternId) : undefined;
  const built = place?.build?.ok === true;
  return {
    wallSystem: system?.name ?? choice.system,
    connector: connector?.name,
    ...(hasSlotFit(choice.system) && choice.slotPct !== 0 ? { slotFit: slotPctLabel(choice.slotPct) } : {}),
    ...(spacing !== 0 ? { spacing: spacingLabel(spacing) } : {}),
    ...(thick !== null ? { boardThickness: `${thick} mm` } : {}),
    layout: pattern?.label,
    format: built ? EXPORT_FORMAT_LABEL[state.exportFormat] : undefined,
    // The user's choice: what Auto resolves to is worked out from the model and stays out.
    orientation: built ? ORIENTATION_LABEL[state.orientation] : undefined,
    ...(place?.build?.ok && place.build.summary.widthMargin > 0 ? { hooks: feedbackNarrowed(place.build.summary.widthMargin) } : {}),
  };
}

