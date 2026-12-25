// A dropped file's bytes to ModelData: limits, sniff, parse (DESIGN §4.6). Every failure is a
// rejection with an AppError.
import { pacer, type Pace } from '../geom/pace';
import { extentOf } from '../geom/tolerances';
import type { ModelData } from '../geom/types';
import { AppError } from '../rpc/protocol';
import { startsWith, type ParseResult, type Tick } from './common';
import { parseGlb } from './glb';
import { LIMITS, type Limits } from './limits';
import { sayNotes } from './notes';
import { parseObj } from './obj';
import { parsePly } from './ply';
import { noSurface, textGltf } from './refusals';
import { sniff } from './sniff';
import { parseStl } from './stl';
import { parse3mf } from './threemf/read';

export async function loadModel(
  bytes: Uint8Array,
  name: string,
  tick: Tick,
  limits: Limits = LIMITS,
  pace: Pace = pacer(tick),
): Promise<ModelData> {
  if (bytes.byteLength > limits.maxFileBytes) {
    throw new AppError('too-large', 'The file is over the size limit.', {
      detail: { bytes: bytes.byteLength, limit: limits.maxFileBytes },
    });
  }
  const format = sniff(bytes, name);
  if (format === 'f3d-archive') throw new AppError('f3d-archive', 'The file is a Fusion archive.');
  if (format === 'unknown') {
    // A .gltf by its name and its first character: said in its own words, and refused as any unknown file is.
    if (/\.gltf$/i.test(name) && startsWith(bytes, '{')) throw textGltf();
    throw new AppError('unsupported-format', 'The file type is not recognised.');
  }
  if (format === 'step' || format === 'iges' || format === 'brep') {
    // Recognised, but the CAD readers arrive with L6.
    throw new AppError('unsupported-format', 'There is no reader for this file type yet.', { detail: { format } });
  }

  await tick();
  let parsed: ParseResult;
  if (format === 'stl') parsed = await parseStl(bytes, limits.maxTriangles, pace);
  else if (format === 'obj') parsed = await parseObj(bytes, limits.maxTriangles, pace);
  else if (format === 'ply') parsed = await parsePly(bytes, limits.maxTriangles, pace, limits.memory);
  else if (format === 'glb') parsed = await parseGlb(bytes, limits.maxTriangles, pace, limits.memory);
  else parsed = await parse3mf(bytes, limits, pace);
  await tick();

  const { mesh, bodies, declaredUnit, scaleToMm, nanDropped } = parsed;
  if (mesh.indices.length === 0) throw noSurface(format, parsed) ?? new AppError('empty-model', 'The file contains no triangles.');
  const { min, max } = await extentOf(mesh, pace);
  const bbox = { min, max };
  return {
    mesh,
    bodies,
    format,
    unit: { declared: declaredUnit, applied: declaredUnit ?? 'mm', scaleToMm, suggestion: null },
    bbox,
    volume: null,
    // A placeholder: the session replaces it with the repaired mesh's mass properties.
    comM: [(bbox.min[0] + bbox.max[0]) / 2, (bbox.min[1] + bbox.max[1]) / 2, (bbox.min[2] + bbox.max[2]) / 2],
    report: { welded: 0, degenerate: 0, duplicate: 0, flipped: 0, openEdges: 0, nonManifoldEdges: 0, holesFilled: 0, nanDropped },
    proxy: null,
    notes: sayNotes(nanDropped, parsed.notes ?? []),
  };
}
