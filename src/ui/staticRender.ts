// Whether the tree is being rendered to HTML by the build (tools/prerender.ts) rather than in a browser. What only the
// browser can know, such as what this device has saved, is left out of the HTML: a reader that runs no script would
// otherwise read the build's guess as fact.
import { createContext } from 'preact';

export const StaticRender = createContext(false);
