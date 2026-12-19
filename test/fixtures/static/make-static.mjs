// Writes the committed static fixtures (DESIGN §11.1): fake.f3d, tiny.3mf and tiny-bambu.3mf.
// Usage: node test/fixtures/static/make-static.mjs [--check]
// --check rebuilds the three in memory and exits 1, naming the file, if any differs from the
// committed bytes. A fixed level and an mtime built from local fields make the bytes
// independent of the machine's time zone.
import { readFileSync, writeFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';

const ZIP_OPTIONS = { level: 9, mtime: new Date(1980, 0, 1) };

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>
`;

const RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`;

// The box (0, 0, 0)–(20, 10, 5); each triangle is CCW seen from outside.
const BOX_VERTICES = [
  [0, 0, 0], [20, 0, 0], [20, 10, 0], [0, 10, 0],
  [0, 0, 5], [20, 0, 5], [20, 10, 5], [0, 10, 5],
];
const BOX_TRIANGLES = [
  [0, 2, 1], [0, 3, 2], // z = 0
  [4, 5, 6], [4, 6, 7], // z = 5
  [0, 1, 5], [0, 5, 4], // y = 0
  [3, 7, 6], [3, 6, 2], // y = 10
  [0, 4, 7], [0, 7, 3], // x = 0
  [1, 2, 6], [1, 6, 5], // x = 20
];

// Object 2 is object 1 turned 90° about Z, then moved +30 in x: (x, y, z) → (30 − y, x, z).
// The second build item moves it +40 in y.
const MODEL = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    <object id="1" name="Block" type="model">
      <mesh>
        <vertices>
${BOX_VERTICES.map(([x, y, z]) => `          <vertex x="${x}" y="${y}" z="${z}"/>`).join('\n')}
        </vertices>
        <triangles>
${BOX_TRIANGLES.map(([a, b, c]) => `          <triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('\n')}
        </triangles>
      </mesh>
    </object>
    <object id="2" name="Turned block" type="model">
      <components>
        <component objectid="1" transform="0 1 0 -1 0 0 0 0 1 30 0 0"/>
      </components>
    </object>
  </resources>
  <build>
    <item objectid="1"/>
    <item objectid="2" transform="1 0 0 0 1 0 0 0 1 0 40 0"/>
  </build>
</model>
`;

// tiny-bambu.3mf: the production extension's layout, as Bambu Studio and Orca Slicer write it.
// The root part holds object 2, whose one component is object 1 of the part
// /3D/Objects/object_1.model (p:path); the build item puts it at (128, 128, 2.5) on the bed. Both
// parts declare the production namespace and require it; the object part's build is empty.
// 3D/_rels/3dmodel.model.rels lists the object part and model_settings.config stands for the
// slicer's settings: the reader needs neither.
const PROD = 'http://schemas.microsoft.com/3dmanufacturing/production/2015/06';
const BAMBU_MODEL = (body) => `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" \
xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="${PROD}" requiredextensions="p">
${body}</model>
`;
const BAMBU_ROOT = BAMBU_MODEL(` <metadata name="Application">BambuStudio-01.10.00.00</metadata>
 <metadata name="BambuStudio:3mfVersion">1</metadata>
 <resources>
  <object id="2" p:UUID="00000001-61cb-4c03-9d28-80fed5dfa1dc" type="model">
   <components>
    <component p:path="/3D/Objects/object_1.model" objectid="1" p:UUID="00010000-b206-40ff-9872-83e8017abed1" \
transform="1 0 0 0 1 0 0 0 1 0 0 0"/>
   </components>
  </object>
 </resources>
 <build p:UUID="2c7c17d8-22b5-4d84-8835-1976022ea369">
  <item objectid="2" p:UUID="00000002-b1ec-4553-aec9-835e5b724bb4" transform="1 0 0 0 1 0 0 0 1 128 128 2.5" printable="1"/>
 </build>
`);
// tiny.3mf's box centred on its own origin, as Bambu writes an object: (−10, −5, −2.5)–(10, 5, 2.5).
const BAMBU_OBJECT = BAMBU_MODEL(` <metadata name="BambuStudio:3mfVersion">1</metadata>
 <resources>
  <object id="1" p:UUID="00010000-81cb-4c03-9d28-80fed5dfa1dc" type="model">
   <mesh>
    <vertices>
${BOX_VERTICES.map(([x, y, z]) => `     <vertex x="${x - 10}" y="${y - 5}" z="${z - 2.5}"/>`).join('\n')}
    </vertices>
    <triangles>
${BOX_TRIANGLES.map(([a, b, c]) => `     <triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('\n')}
    </triangles>
   </mesh>
  </object>
 </resources>
 <build/>
`);
const BAMBU_RELS = (target) => `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="${target}" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`;
const BAMBU_CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="config" ContentType="text/xml"/>
</Types>
`;
const BAMBU_SETTINGS = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="2">
    <metadata key="name" value="Block"/>
    <metadata key="extruder" value="1"/>
    <part id="1" subtype="normal_part">
      <metadata key="name" value="Block"/>
    </part>
  </object>
</config>
`;

const FIXTURES = {
  'fake.f3d': { 'a.smb': strToU8('dummy smb\n'), 'b.smbh': strToU8('dummy smbh\n') },
  'tiny.3mf': {
    '[Content_Types].xml': strToU8(CONTENT_TYPES),
    '_rels/.rels': strToU8(RELS),
    '3D/3dmodel.model': strToU8(MODEL),
  },
  'tiny-bambu.3mf': {
    '[Content_Types].xml': strToU8(BAMBU_CONTENT_TYPES),
    '_rels/.rels': strToU8(BAMBU_RELS('/3D/3dmodel.model')),
    '3D/3dmodel.model': strToU8(BAMBU_ROOT),
    '3D/_rels/3dmodel.model.rels': strToU8(BAMBU_RELS('/3D/Objects/object_1.model')),
    '3D/Objects/object_1.model': strToU8(BAMBU_OBJECT),
    'Metadata/model_settings.config': strToU8(BAMBU_SETTINGS),
  },
};

const check = process.argv.includes('--check');
let differs = false;
for (const [name, entries] of Object.entries(FIXTURES)) {
  const bytes = zipSync(entries, ZIP_OPTIONS);
  const url = new URL(name, import.meta.url);
  if (!check) {
    writeFileSync(url, bytes);
    console.log(`wrote ${name} (${bytes.length} bytes)`);
    continue;
  }
  let committed;
  try {
    committed = readFileSync(url);
  } catch {
    committed = null;
  }
  if (!committed || !committed.equals(bytes)) {
    console.error(`${name} differs from what make-static.mjs builds; run it without --check`);
    differs = true;
  }
}
if (differs) process.exit(1);
