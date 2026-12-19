import type { JSX } from 'preact';

/**
 * A message with its suggested action, its action buttons, or both (DESIGN §9.2, §9.3). It carries
 * no position or width, so it sits in the stage (App places it) or in the flow of the sidebar.
 * A danger banner is announced at once (`alert`); a warn banner does not block, so politely (`status`).
 */
export function Banner(props: {
  tone: 'danger' | 'warn';
  message: string;
  action?: string;
  actions?: ReadonlyArray<{ label: string; testId: string; disabled?: boolean; onClick: () => void }>;
  testId: string;
  onDismiss?: () => void;
}): JSX.Element {
  const { tone, message, action, actions, testId, onDismiss } = props;
  return (
    <div class={`banner banner-${tone}`} role={tone === 'danger' ? 'alert' : 'status'} data-testid={testId}>
      <p class="banner-message" data-testid={`${testId}-message`}>
        {message}
      </p>
      {action !== undefined && (
        <p class="banner-action" data-testid={`${testId}-action`}>
          {action}
        </p>
      )}
      {actions && (
        <div class="banner-actions">
          {actions.map((a) => (
            <button key={a.testId} type="button" class="button" data-testid={a.testId} disabled={a.disabled} onClick={a.onClick}>
              {a.label}
            </button>
          ))}
        </div>
      )}
      {onDismiss && (
        <button type="button" class="button banner-dismiss" data-testid={`${testId}-dismiss`} onClick={onDismiss}>
          Dismiss
        </button>
      )}
    </div>
  );
}
