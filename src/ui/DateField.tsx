import React, { useId } from 'react';
import { cn } from '../lib/cn';

export interface DateFieldProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  displayPreview?: string;
  min?: string;
  max?: string;
  helperText?: string;
  error?: string;
  id?: string;
  name?: string;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  className?: string;
  inputProps?: Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    | 'value'
    | 'onChange'
    | 'id'
    | 'name'
    | 'type'
    | 'min'
    | 'max'
    | 'disabled'
    | 'readOnly'
    | 'required'
  >;
}

export const DateField: React.FC<DateFieldProps> = ({
  label,
  value,
  onChange,
  displayPreview,
  min,
  max,
  helperText,
  error,
  id,
  name,
  disabled = false,
  readOnly = false,
  required = false,
  className,
  inputProps,
}) => {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const helperId = `${inputId}-helper`;
  const errorId = `${inputId}-error`;
  const describedBy = error
    ? errorId
    : displayPreview || helperText
      ? helperId
      : undefined;

  return (
    <div className={cn('as-field-group', className)}>
      {label ? (
        <label className="as-field-label" htmlFor={inputId}>
          <span>{label}</span>
          {required ? <span aria-hidden="true">*</span> : null}
        </label>
      ) : null}

      <div
        className={cn(
          'as-input-wrap',
          Boolean(error) && 'as-input-wrap--error',
          disabled && 'as-input-wrap--disabled'
        )}
      >
        <input
          {...inputProps}
          id={inputId}
          name={name}
          type="date"
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          readOnly={readOnly}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn('as-input tabular-nums', inputProps?.className)}
        />
      </div>

      {error ? (
        <p id={errorId} className="as-field-error" role="alert">
          {error}
        </p>
      ) : displayPreview || helperText ? (
        <p id={helperId} className="as-field-helper">
          {displayPreview ?? helperText}
        </p>
      ) : null}
    </div>
  );
};
