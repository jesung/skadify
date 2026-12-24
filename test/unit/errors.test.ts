import { describe, expect, it } from 'vitest';
import { describeError, ERROR_TEXT, RELOAD_ACTION, toErrorJSON } from '../../src/app/errors';
import { BUILD_FAILURE } from '../../src/app/strings';
import { NOT_SOLID_MESSAGE } from '../../src/geom/manifoldBridge';
import { LIMITS } from '../../src/io/limits';
import { AppError } from '../../src/rpc/protocol';

describe('app/errors', () => {
  it('has a message and an action for every code', () => {
    const entries = Object.entries(ERROR_TEXT);
    expect(entries).toHaveLength(17);
    for (const [code, { message, action }] of entries) {
      expect(message, code).not.toBe('');
      expect(action, code).not.toBe('');
    }
  });

  // LAUNCH-PLAN §2 item 6: a model with gaps gets no download with separate parts, now or "in a later version".
  it('promises no separate-parts download for a model with gaps or a failed join', () => {
    const texts = [
      ERROR_TEXT['not-solid'].message,
      ERROR_TEXT['not-solid'].action,
      ERROR_TEXT['boolean-failed'].action,
      BUILD_FAILURE['not-solid'] ?? '',
      NOT_SOLID_MESSAGE,
    ];
    for (const text of texts) expect(text).not.toMatch(/separate|later version/i);
  });

  it("describes an error with its code's text, or the reload action once the worker has stopped", () => {
    const parseFailed = { code: 'parse-failed', message: 'offset 12', recoverable: true } as const;
    expect(describeError(parseFailed)).toEqual(ERROR_TEXT['parse-failed']);
    expect(describeError({ ...parseFailed, detail: { offset: 12 } })).toEqual(ERROR_TEXT['parse-failed']);
    // Freeing memory may let the same file load (§9.3).
    expect(ERROR_TEXT['out-of-memory'].action).toBe('Close other tabs, or export the model with less detail.');
    expect(describeError({ code: 'out-of-memory', message: '', detail: { reload: 1 }, recoverable: false })).toEqual({
      message: ERROR_TEXT['out-of-memory'].message,
      action: RELOAD_ACTION,
    });
  });

  it('a file of no known format cannot be read; a recognised one without a reader keeps its message (B1)', () => {
    const unknown = { code: 'unsupported-format', message: '', recoverable: true } as const;
    expect(describeError(unknown)).toEqual({ message: 'skadify can’t read this file.', action: 'It reads STL, 3MF, OBJ, PLY and GLB.' });
    expect(describeError({ ...unknown, detail: { format: 'step' } })).toEqual({ message: 'This file type is not supported.', action: 'Drop an STL, 3MF, OBJ, PLY or GLB file.' });
  });

  it('words empty-model for both of its causes: no triangle, or none that survives repair', () => {
    expect(ERROR_TEXT['empty-model'].message).toBe(
      'This file has no usable triangles: it has none, or each one has no area, is too thin or repeats another.',
    );
  });

  it('states the limits in the too-large message', () => {
    expect(ERROR_TEXT['too-large'].message).toContain(`${LIMITS.maxFileBytes / 1e6} MB`);
    expect(ERROR_TEXT['too-large'].message).toContain(`${LIMITS.maxTriangles / 1e6} million triangles`);
  });

  it('shows the words an error carries (the memory rule, written in the worker) in place of its code’s', () => {
    const carried = { code: 'too-large', message: 'This model needs about 5.4 GB.', recoverable: true, detail: { memory: 1, say: 'Export it with less detail.' } } as const;
    expect(describeError(carried)).toEqual({ message: 'This model needs about 5.4 GB.', action: 'Export it with less detail.' });
    expect(describeError({ ...carried, detail: { say: 'Second line.', yes: 'Open anyway', no: 'Don’t open', reload: 1 } })).toEqual({ message: carried.message, action: 'Second line.' });
    // Without it, the code's own text, and the reload action as before.
    expect(describeError({ ...carried, detail: { limit: 2 } })).toEqual(ERROR_TEXT['too-large']);
    expect(describeError({ ...carried, detail: { say: 1 } })).toEqual(ERROR_TEXT['too-large']);
    expect(describeError({ ...carried, detail: { reload: 1 } })).toEqual({ message: ERROR_TEXT['too-large'].message, action: RELOAD_ACTION });
  });

  it('turns anything thrown into an AppErrorJSON', () => {
    const tooLarge = new AppError('too-large', 'Too large.', { detail: { bytes: 684, limit: 100 } });
    expect(toErrorJSON(tooLarge)).toEqual(tooLarge.toJSON());
    expect(toErrorJSON(new Error('boom'))).toEqual({ code: 'internal', message: 'boom', recoverable: true });
    expect(toErrorJSON('text')).toEqual({ code: 'internal', message: 'text', recoverable: true });
  });
});
