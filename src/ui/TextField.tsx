import React, { useId } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from '../i18n';
import { cn } from '../lib/cn';
import { IconButton } from './IconButton';

export interface TextFieldProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  helperText?: string;
  error?: string;
  id?: string;
  name?: string;
  type?: 'text' | 'search' | 'tel' | 'email';
  lang?: string;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  autoFocus?: boolean;
  leadingIcon?: React.ReactNode;
  trailingAction?: React.ReactNode;
  clearable?: boolean;
  suggestions?: string[];
  onSelectSuggestion?: (suggestion: string) => void;
  className?: string;
  inputProps?: Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    | 'value'
    | 'onChange'
    | 'id'
    | 'name'
    | 'type'
    | 'placeholder'
    | 'disabled'
    | 'readOnly'
    | 'required'
    | 'autoFocus'
    | 'lang'
  >;
}

export const TextField: React.FC<TextFieldProps> = ({
  label,
  value,
  onChange,
  placeholder,
  helperText,
  error,
  id,
  name,
  type = 'text',
  lang,
  disabled = false,
  readOnly = false,
  required = false,
  autoFocus = false,
  leadingIcon,
  trailingAction,
  clearable = false,
  suggestions,
  onSelectSuggestion,
  className,
  inputProps,
}) => {
  const { t } = useTranslation();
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
        {leadingIcon ? (
          <span className="as-input-leading" aria-hidden="true">
            {leadingIcon}
          </span>
        ) : null}

        <input
          {...inputProps}
          id={inputId}
          name={name}
          type={type}
          lang={lang}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          readOnly={readOnly}
          required={required}
          autoFocus={autoFocus}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn('as-input', inputProps?.className)}
        />

        {clearable && value && !disabled && !readOnly ? (
          <IconButton
            aria-label={t('common.clear')}
            size="sm"
            variant="ghost"
            onClick={() => onChange('')}
          >
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </IconButton>
        ) : null}

        {trailingAction ?? null}
      </div>

      {error ? (
        <p id={errorId} className="as-field-error" role="alert">
          {error}
        </p>
      ) : helperText ? (
        <p id={helperId} className="as-field-helper">
          {helperText}
        </p>
      ) : null}

      {suggestions && suggestions.length > 0 ? (
        <div className="as-suggestions" role="group" aria-label={label ?? placeholder}>
          {suggestions.map((item) => (
            <button
              key={item}
              type="button"
              className="as-suggestion-chip"
              onClick={() => {
                if (onSelectSuggestion) {
                  onSelectSuggestion(item);
                } else {
                  onChange(item);
                }
              }}
            >
              {item}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
};
