import '../lockdown';
import { manifold } from '../geom/manifoldBridge';
import { PROBE_URL, refused } from '../probe';
import type { GeomOps } from '../rpc/protocol';
import { serve } from '../rpc/server';
import { createSession } from './session';

// With both the DOM and WebWorker libs loaded, `self` is typed as a Window.
const scope = self as unknown as DedicatedWorkerGlobalScope;
const session = createSession();

serve<GeomOps>(scope, {
  'session.load': session.load,
  'session.setUnit': session.setUnit,
  'session.setBodies': session.setBodies,
  'analyze.back': session.back,
  'analyze.up': session.up,
  'session.setFrame': session.setFrame,
  'place.suggest': session.suggest,
  'place.check': session.check,
  'build.preview': session.preview,
  'build.apply': session.apply,
  'export.encode': session.encode,
  'coupon.build': session.coupon,
  'pick.ray': session.ray,
  'analyze.planeAt': session.planeAt,
  'analyze.surfaces': session.surfaces,
  'analyze.surfaceAt': session.surfaceAt,
  'analyze.mounts': session.mounts,
  'analyze.recesses': session.recesses,
  'analyze.existing': session.existing,
  'build.removal': session.removal,
  'session.removeMount': session.removeMount,

  // The self-test's worker row: a worker takes its CSP from its own response headers (§2.3).
  'probe.network': async () => ({
    fetchBlocked: await refused(scope, () => void fetch(PROBE_URL, { cache: 'no-store' }).catch(() => {})),
  }),

  // A cube of known volume shows the engine initialised from the bundled WASM.
  'smoke.manifold': async () => {
    const { Manifold } = await manifold();
    const cube = Manifold.cube([10, 10, 10], false);
    try {
      return { volume: cube.volume() };
    } finally {
      cube.delete();
    }
  },
});
