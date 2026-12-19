import type { JSX, Ref } from 'preact';

/**
 * A segmented choice (DESIGN §9.6): native radios in a fieldset, so arrow keys and focus work as the
 * platform's. Controlled: it shows `value` until the caller changes it. autocomplete="off": the
 * browser keeps no record of the choice in session history (§2.2).
 */
export function Segmented<T extends string>(props: {
  legend: string;
  name: string;
  testId: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  disabled?: boolean;
  /** The id of the element that describes the group (the line under it). */
  describedBy?: string;
  fieldsetRef?: Ref<HTMLFieldSetElement>;
  onChange: (value: T) => void;
}): JSX.Element {
  const { legend, name, testId, options, value, disabled = false, describedBy, fieldsetRef, onChange } = props;
  return (
    <fieldset class="segmented" data-testid={testId} disabled={disabled} aria-describedby={describedBy} ref={fieldsetRef}>
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={o.value} class="segment">
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            autocomplete="off"
            data-testid={`${testId}-${o.value}`}
            onChange={() => onChange(o.value)}
          />
          <span>{o.label}</span>
        </label>
      ))}
    </fieldset>
  );
}
