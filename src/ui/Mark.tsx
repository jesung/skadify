import type { Mark as MarkKind } from '../app/flow';
import { markLine } from '../app/copy/marks';

/** A mark and its reason as words, never colour alone (combined spec §1). */
export function Mark({ mark, reason, testId }: { mark: MarkKind; reason?: string | null; testId?: string }) {
  return (
    <span class={`mark mark-${mark}`} data-mark={mark} data-testid={testId}>
      {markLine(mark, reason ?? null)}
    </span>
  );
}
