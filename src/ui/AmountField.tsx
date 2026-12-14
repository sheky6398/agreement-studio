import React, { useId } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { cn } from '../lib/cn';

export interface AmountFieldProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  words?: string;
  wordsValid?: boolean;
  currencySymbol?: string;
  placeholder?: string;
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
    | 'inputMode'
    | 'placeholder'
    | 'disabled'
    | 'readOnly'
    | 'required'
  >;
}

export const AmountField: React.FC<AmountFieldProps> = ({
  label,
  value,
  onChange,
  words,
  wordsValid = false,
  currencySymbol = '₹',
  placeholder,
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
  const describedBy = error ? errorId : helperText ? helperId : undefined;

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
        {currencySymbol ? (
          <span className="as-input-prefix" aria-hidden="true">
            {currencySymbol}
          </span>
        ) : null}

        <input
          {...inputProps}
          id={inputId}
          name={name}
          type="text"
          inputMode="numeric"
          pattern="[0-9,]*"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          readOnly={readOnly}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn('as-input tabular-nums', inputProps?.className)}
        />
      </div>

      {words ? (
        <div
          className={cn(
            'as-amount-words',
            wordsValid && 'as-amount-words--valid'
          )}
        >
          {wordsValid ? (
            <CheckCircle2 size={14} strokeWidth={2.2} aria-hidden="true" />
          ) : null}
          <span>{words}</span>
        </div>
      ) : null}

      {error ? (
        <p id={errorId} className="as-field-error" role="alert">
          {error}
        </p>
      ) : helperText ? (
        <p id={helperId} className="as-field-helper">
          {helperText}
        </p>
      ) : null}
    </div>
  );
};
