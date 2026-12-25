// What the user reads for each error code: one message and one suggested action (DESIGN §4.1,
// §4.5). Landings from L3 on may refine their own codes' text.
import { AppError, type AppErrorJSON, type ErrorCode } from '../rpc/protocol';
import { MODEL_UNREADABLE } from './copy/model';

export const RELOAD_ACTION = 'Reload the page.';

export const ERROR_TEXT: Record<ErrorCode, { message: string; action: string }> = {
  cancelled: { message: 'Loading was cancelled.', action: 'Drop the file again to load it.' },
  // A file skadify cannot read (B1; review change 1). A recognised format with no reader yet (STEP) keeps
  // RECOGNISED_FORMAT's text, and a Fusion archive its own.
  'unsupported-format': MODEL_UNREADABLE,
  // L6 restores "STEP (best) or 3MF" (§1.3); STEP is not readable before it.
  'f3d-archive': {
    message: 'This is a Fusion archive. skadify cannot read Fusion’s internal format.',
    action: 'In Fusion: File > Export, choose 3MF, then drop that file here.',
  },
  'compressed-glb': {
    message: 'This GLB file is compressed (Draco or meshopt), which skadify cannot read.',
    action: 'Export it again without Draco or meshopt compression.',
  },
  'parse-failed': {
    message: 'This file could not be read. It may be damaged or incomplete.',
    action: 'Export it again from the program that made it.',
  },
  // A file of no triangle, or one whose every triangle repair drops (§6.2).
  'empty-model': {
    message: 'This file has no usable triangles: it has none, or each one has no area, is too thin or repeats another.',
    action: 'Export the model again and check that it contains geometry.',
  },
  'too-large': {
    message: 'This model is too large: skadify reads files up to 400 MB and 5 million triangles.',
    action: 'Export it with less detail.',
  },
  'out-of-memory': {
    message: 'This model is too heavy for that step.',
    action: 'Close other tabs, or export the model with less detail.',
  },
  'cad-import-failed': {
    message: 'The CAD file could not be converted to a mesh.',
    action: 'Try exporting AP214 or AP242, or a 3MF.',
  },
  'threemf-required-extension': {
    message: 'This 3MF file needs a 3MF extension that skadify cannot read.',
    action: 'Export the model as STL, or as a 3MF without extensions.',
  },
  'not-solid': {
    message: 'The model is not a closed solid, so it cannot be merged with its connectors.',
    action: 'Close the gaps in the program that made it, then load it again.',
  },
  'boolean-failed': {
    message: 'The connectors could not be joined to the model.',
    action: 'Try another layout.',
  },
  'connector-detached': { message: 'A connector would not touch the model.', action: 'Move it to a site on the model.' },
  'no-back-face': {
    message: 'No side of the model was found to mount it by.',
    action: 'Pick a face on the model, or add a flat pad.',
  },
  'no-valid-placement': {
    message: 'No connector placement fits this model.',
    action: 'Try another connector, or add a flat pad.',
  },
  // §8.3: the cut itself failed, or its result did not verify; the session's model is as it was.
  'removal-failed': {
    message: 'The old connectors could not be removed. The part is unchanged.',
    action: 'Pick another surface, or go on with the part as it is.',
  },
  'wasm-init-failed': {
    message: 'The geometry engine could not start.',
    action: 'Reload the page; if it keeps failing, your browser may not support WebAssembly.',
  },
  internal: {
    message: 'Something went wrong inside skadify.',
    action: 'Try again; if it keeps happening, reload the page.',
  },
};

/** A file whose format is recognised but not read yet (STEP, PLY, GLB…; `detail.format` names it): today's message. */
export const RECOGNISED_FORMAT = { message: 'This file type is not supported.', action: 'Drop an STL, OBJ or 3MF file.' } as const;

/**
 * The code whose text says `error`: its own, except for a call lost to another call's crash (rpc/client.ts answers it
 * `cancelled` with the crash's code as `detail.cause`). Nobody cancelled that one, so it reads as the crash does.
 */
function saidAs(error: AppErrorJSON): ErrorCode {
  const cause = error.code === 'cancelled' ? error.detail?.cause : undefined;
  return typeof cause === 'string' && Object.hasOwn(ERROR_TEXT, cause) ? (cause as ErrorCode) : error.code;
}

/** The text for an error; after a second worker crash the client has stopped, and only a reload helps (§4.5). */
export function describeError(error: AppErrorJSON): { message: string; action: string } {
  const recognised = error.code === 'unsupported-format' && error.detail?.format !== undefined;
  const { message, action } = recognised ? RECOGNISED_FORMAT : ERROR_TEXT[saidAs(error)];
  return { message, action: error.detail?.reload === 1 ? RELOAD_ACTION : action };
}

export function toErrorJSON(e: unknown): AppErrorJSON {
  if (e instanceof AppError) return e.toJSON();
  return { code: 'internal', message: e instanceof Error ? e.message : String(e), recoverable: true };
}
