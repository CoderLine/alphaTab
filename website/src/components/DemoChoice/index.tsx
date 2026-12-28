import { useId } from 'react';

export interface DemoChoiceProps<T extends string | number> {
    /** Shown in front of the options. */
    label: string;
    /** Pairs of value and text. */
    options: readonly (readonly [T, string])[];
    value: NoInfer<T>;
    onChange: (value: NoInfer<T>) => void;
}

/** A row of options of which one is active: radio buttons in the look of the segments of the player. */
export function DemoChoice<T extends string | number>({ label, options, value, onChange }: DemoChoiceProps<T>) {
    const id = useId();
    return (
        <div className="demo-choice" role="radiogroup" aria-labelledby={id}>
            <span id={id}>{label}</span>
            <div>
                {options.map(([key, text]) => (
                    <label key={key}>
                        <input type="radio" name={`${id}-choice`} checked={value === key} onChange={() => onChange(key)} />
                        {text}
                    </label>
                ))}
            </div>
        </div>
    );
}
