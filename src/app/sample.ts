// The sample models (owner, 2026-12-18; supersedes decision 7's bin): a wall planter, a headphone hanger and a tray,
// original shapes generated in code (app/sampleShapes.ts), so trying the tool needs no file of the visitor's own and
// no licence question. A sample reaches the worker as a dropped file does: the guided drop card's buttons call
// `controller.loadSample(id)`, which loads `await sampleFile(id)`.
//
// The shapes are a chunk of their own, so the first load does not carry them. App asks for it when idle, beside the
// later steps' chunk (DESIGN §3.4), so a sample click makes no request, and the README's flight-mode check (load the
// page, go offline, keep using it) still works with a sample.
import { writeStl } from '../export/stl';
import { identity } from '../geom/mat4';
import { NO_PACE } from '../geom/pace';
import type * as ShapesModule from './sampleShapes';
import type { SampleShape } from './sampleShapes';

export type SampleId = SampleShape;

/** In the order the drop card offers them. */
export const SAMPLE_IDS: readonly SampleId[] = ['planter', 'headphone-hanger', 'tray'];

/** A sample's file name: downloads are named `sample-<id>-<system>-<connector>`. No extension: the worker sniffs a
 *  binary STL by its content. */
export const sampleName = (id: SampleId): string => `sample-${id}`;

/** The shapes chunk's module: the meshes and their pictures (`sampleDrawing`). */
export type SampleShapes = typeof ShapesModule;
type Shapes = SampleShapes;
let shapes: Promise<Shapes> | null = null;

/**
 * Asks for the shapes' chunk, once: one more static file of the site, by `import()` only (as `requestLaterSteps`).
 * A request that failed is made again at the next call, which helps only where the browser fetches a failed module
 * again: Chromium keeps the failure for the page's life, and the error's own line says to reload.
 */
export function requestSampleShapes(): Promise<Shapes> {
  if (!shapes) {
    const asked = import('./sampleShapes');
    shapes = asked;
    asked.catch(() => {
      if (shapes === asked) shapes = null;
    });
  }
  return shapes;
}

/** The sample as a dropped file would arrive: a binary STL named `sampleName(id)`. Rejects when the shapes' chunk
 *  cannot be had. */
export async function sampleFile(id: SampleId): Promise<File> {
  const { sampleMesh } = await requestSampleShapes();
  const bytes = await writeStl([sampleMesh(id)], identity(), NO_PACE);
  return new File([bytes], sampleName(id), { type: 'model/stl' });
}
