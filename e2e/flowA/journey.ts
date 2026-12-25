// Flow A's journey at `/`: every step's pass, in the order a user meets the guided cards, visit by visit.
// privacy.spec.ts runs it and accounts for every request it makes. A new visit goes here; a new action on an existing
// visit goes in its step file. Print has no pass: at `/` skadify answers it and offers no position (owner decision 37).
import type { FlowA, Pass, Visit } from './context.ts';
import { pass as board } from './board.ts';
import { pass as model } from './model.ts';
import { pass as side } from './side.ts';
import { pass as hangs } from './hangs.ts';
import { pass as use } from './use.ts';
import { pass as hooks } from './hooks.ts';
import { pass as fit } from './fit.ts';
import { pass as review } from './review.ts';

async function visit(a: FlowA, v: Visit, passes: readonly Pass[]): Promise<void> {
  a.visit = v;
  for (const p of passes) await p(a);
}

export async function journey(a: FlowA): Promise<void> {
  a.system = 'skadis';
  await visit(a, 'skadis', [board, model, side, hangs, use, hooks, fit, review]);
  for (const system of ['multiboard', 'opengrid'] as const) {
    a.system = system;
    await visit(a, 'slots', [board, hooks, review, fit]);
    await visit(a, 'slot-coupons', [fit]);
  }
  a.system = 'skadis';
  await visit(a, 'skadis-again', [board]);
  await visit(a, 'old-connectors', [model, side]);
  await visit(a, 'tiny', [model, hangs, use]);
  await visit(a, 'f3d', [model]);
}
