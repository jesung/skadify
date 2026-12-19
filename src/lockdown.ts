// The first import of every entry and worker (DESIGN §2.2). connect-src does not govern
// WebRTC, and `webrtc 'block'` is not enforced everywhere, so the constructors are removed
// before any other module runs. Defence in depth, not a boundary against earlier code.
import { RTC_GLOBALS } from './names';

for (const name of RTC_GLOBALS) {
  Object.defineProperty(globalThis, name, { value: undefined, writable: false, configurable: false });
}
