// Model (step 2; B1): the file or the sample, the reading stages in the panel, and the size question measured against
// the board. Dimensions are words on the screen only: nothing here is stored.
import type { ModelData, Unit } from '../../geom/types';
import type { StageName } from '../../rpc/protocol';
import { UNIT_LABEL } from '../strings';
import { CHANGE_REMOVED, changeRepairs } from './spacing';

export const MODEL_QUESTION = 'Which model do you want to hang?';
/** The drop card's small print, before its help. */
export const MODEL_FORMATS = 'Reads STL, 3MF and OBJ.';
export const MODEL_CONTINUE = 'Continue';
export const MODEL_STAGES_LABEL = 'Reading your file';

/** A reading stage as the panel's line: the existing stage label as a sentence, `Reading the file…`. */
export const stageLine = (label: string): string => `${label.charAt(0).toUpperCase()}${label.slice(1)}…`;
/** The stages of reading a file, in the order the worker reports them; a file passes those it needs. */
export const READING_STAGES: readonly StageName[] = ['read', 'parse', 'tessellate', 'weld', 'repair', 'solid', 'proxy'];

const mm = new Intl.NumberFormat('en', { maximumFractionDigits: 1, useGrouping: false });
const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0, useGrouping: false });

/** `120 × 85 × 40 mm`: the extents along x, y and z. */
export const sizeWords = (size: readonly [number, number, number]): string => `${size.map((e) => mm.format(e)).join(' × ')} mm`;
/** `about 3 holes wide`; under one hole, `less than 1 hole wide`. */
export const holesWide = (holes: number): string => (holes < 1 ? 'less than 1 hole wide' : `about ${holes} ${holes === 1 ? 'hole' : 'holes'} wide`);
/** The size line: `120 × 85 × 40 mm: about 3 holes wide`. */
export const sizeLine = (size: readonly [number, number, number], holes: number): string => `${sizeWords(size)}: ${holesWide(holes)}`;
/** The step's value: `120 mm wide`. */
export const modelValue = (width: number): string => `${whole.format(width)} mm wide`;

/** The size question (blocks): asked in place of the step's question. */
export const SIZE_QUESTION = 'Is this the real size?';
export const SIZE_HELP = 'Your file does not say mm or inches. In mm, the part is smaller than one hole of the board.';
export const sizeInches = (size: readonly [number, number, number]): string => `It is in inches: make it ${sizeWords(size)}`;
/** The Suggested mark's reason on the inches answer. */
export const sizeInchesReason = (holes: number): string => `it then covers ${Math.max(1, holes)} ${holes <= 1 ? 'hole' : 'holes'}`;
export const SIZE_KEEP = 'No, it really is this small';

/** The part is read in a unit other than the file's own (owner decision 20: said in the panel, where it applies). */
export const unitChanged = (applied: Unit, declared: Unit | null): string =>
  declared === null
    ? `The file does not say its unit: its numbers are read as ${UNIT_LABEL[applied]}, not mm.`
    : `The file says ${UNIT_LABEL[declared]}: its numbers are read as ${UNIT_LABEL[applied]} instead.`;

/**
 * What skadify changed in the part, away from the file (owner decision 20), for Model's list: the unit, the repairs,
 * then a removal of the connectors the part had (§8.4). Here, not beside the repairs' words in copy/spacing.ts: that
 * module is in the chunk every page loads, and an import of this one from it would carry these words there.
 */
export const changesOf = ({ unit, report, removed }: Pick<ModelData, 'unit' | 'report' | 'removed'>): string[] => [
  ...(unit.applied === (unit.declared ?? 'mm') ? [] : [unitChanged(unit.applied, unit.declared)]),
  ...changeRepairs(report),
  ...(removed ? [CHANGE_REMOVED] : []),
];

/**
 * The red dot's reasons (change 1, change 10). A model with gaps, said as the build treats it (`src/build/apply.ts`):
 * with no closed body included, every build is refused; with one, connectors go on the closed bodies and a body with
 * gaps is written as it is.
 */
export const MODEL_NOT_SOLID = 'This model has gaps skadify can’t close, so connectors can’t be joined to it and there is no download.';
export const MODEL_SOME_NOT_SOLID = 'A body with gaps gets no connectors and goes into the download as it is. Connectors go on the closed bodies.';
/** The not-solid notice for the included bodies, or null when every included body is closed. */
export const notSolidText = (bodies: readonly { readonly included: boolean; readonly solid: boolean }[]): string | null => {
  const included = bodies.filter((b) => b.included);
  if (!included.some((b) => !b.solid)) return null;
  return included.some((b) => b.solid) ? MODEL_SOME_NOT_SOLID : MODEL_NOT_SOLID;
};
/** The fold over the file's table (name, type, size, triangles, bodies, mesh). */
export const MODEL_DETAILS = 'File details';
export const MODEL_UNIT = 'Is this the real size? Answer the question in the Model step.';
/** A file skadify cannot read (review change 1): the message and what to do, read as one line. */
export const MODEL_UNREADABLE = { message: 'skadify can’t read this file.', action: 'It reads STL, 3MF and OBJ.' } as const;
