// The width a connector is built at for a print orientation (DESIGN §6.12, owner decision 32): the set width, less
// SUPPORT_MARGIN where supports touch its width faces. Pure, no manifold: main can call it before a build.
import type { Orientation } from '../export/orient';
import { SUPPORT_MARGIN } from '../geom/tolerances';
import type { Frame } from '../geom/types';
import type { ConnectorDef } from '../systems/types';
import { supportsWiden } from './printOrient';

/**
 * mm off the connectors' whole width for a print in `o` on the part's `frame`: SUPPORT_MARGIN when supports touch their
 * width faces (`supportsWiden`: on its side, a file lying on its side), else 0 (as hung, an upright file, and every
 * `printRule: 'any'` connector, which supportsWiden never widens).
 */
export function supportMargin(def: ConnectorDef, frame: Frame, o: Orientation): number {
  return supportsWiden(def, frame, o) ? SUPPORT_MARGIN : 0;
}
