// The parts that have no connector of any kind (DESIGN §8.1, §11.1): the list every find must stay silent on, in each
// of the zoo's six file poses (53 parts, 318 cases). One list, so that each find is tried on the same parts.
import { sampleMesh } from '../../src/app/sampleShapes';
import type { TriMesh } from '../../src/geom/types';
import {
  bigMesh,
  binOnPlate,
  box,
  cubby,
  cup,
  edgeSharingCubes,
  gridCube,
  gussetShelf,
  holder,
  hollowCube,
  invertedT,
  notchSlab,
  peakedTop,
  roundDish,
  shelfLip,
  slab,
  slopedTop,
  sphere,
  topHeavy,
  tower,
  tray,
  trayDrafted,
  trayShallow,
  traySquare,
  wideTopT,
} from '../fixtures/gen';
import { holdOutParts, zooParts } from '../fixtures/zoo';

/** Each part's name and mesh as made: the first 28 are the zoo, its hold-out set and the three shipped samples. */
export async function plainParts(): Promise<[string, TriMesh][]> {
  return [
    // The 28 of the plan: the zoo, the hold-out set and the three shipped samples (168 cases).
    ...[...(await zooParts()), ...(await holdOutParts())].map(({ name, mesh }): [string, TriMesh] => [name, mesh]),
    ...(['planter', 'headphone-hanger', 'tray'] as const).map((shape): [string, TriMesh] => [`sampleMesh(${shape})`, sampleMesh(shape)]),
    // And every other connector-free shape gen.ts makes.
    ['slab', await slab()],
    ['binOnPlate', await binOnPlate()],
    ['tray', await tray()],
    ['holder', await holder()],
    ['sphere', await sphere()],
    ['cup', await cup()],
    ['roundDish', await roundDish()],
    ['bigMesh(2000)', await bigMesh(2000)],
    ['notchSlab', await notchSlab()],
    ['invertedT', await invertedT()],
    ['wideTopT', await wideTopT()],
    ['tower', await tower()],
    ['slopedTop', await slopedTop()],
    ['peakedTop', await peakedTop()],
    ['topHeavy', await topHeavy()],
    ['trayShallow', await trayShallow()],
    ['traySquare', await traySquare()],
    ['trayDrafted', await trayDrafted()],
    ['shelfLip', await shelfLip()],
    ['cubby', await cubby()],
    ['gussetShelf', await gussetShelf()],
    ['box(44, 12, 34)', await box(44, 12, 34)],
    ['gridCube(4)', gridCube(4)],
    ['hollowCube', hollowCube()],
    ['edgeSharingCubes', edgeSharingCubes()],
  ];
}
