/**
 * components/ui/Select.tsx
 *
 * Reusable select dropdown primitive matching Input dimensions,
 * borders, focus rings, and validation messaging.
 */

import React from "react";

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  helperText?: string;
  options: SelectOption[];
  placeholder?: string;
}

const BASE_SELECT_STYLES = [
  "block w-full h-10 appearance-none rounded-lg border bg-white",
  "pl-3.5 pr-9 text-sm text-slate-900",
  "transition-colors duration-150",
  "focus:outline-none focus:ring-2 focus:ring-offset-0",
  "disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed",
].join(" ");

const NORMAL_SELECT_STYLES =
  "border-slate-300 hover:border-slate-400 focus:border-blue-600 focus:ring-blue-600/20";
const ERROR_SELECT_STYLES =
  "border-red-500 bg-red-50/30 focus:border-red-600 focus:ring-red-600/20";

function getDescribedBy(
  id: string,
  error?: string,
  helperText?: string
): string | undefined {
  if (error) return `${id}-error`;
  if (helperText) return `${id}-helper`;
  return undefined;
}

const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      label,
      error,
      helperText,
      options,
      placeholder,
      name,
      id,
      required,
      className = "",
      ...props
    },
    ref
  ) => {
    const selectId = id ?? name ?? "";
    const stateStyles = error ? ERROR_SELECT_STYLES : NORMAL_SELECT_STYLES;

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label
            htmlFor={selectId}
            className="text-sm font-medium text-slate-700"
          >
            {label}
            {required && (
              <span className="ml-1 text-red-600" aria-hidden="true">
                *
              </span>
            )}
          </label>
        )}

        <div className="relative">
          <select
            ref={ref}
            id={selectId}
            name={name}
            required={required}
            className={`${BASE_SELECT_STYLES} ${stateStyles} ${className}`.trim()}
            aria-invalid={!!error}
            aria-required={required || undefined}
            aria-describedby={getDescribedBy(selectId, error, helperText)}
            {...props}
          >
            {placeholder && (
              <option value="" disabled hidden>
                {placeholder}
              </option>
            )}
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <span
            className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-slate-400"
            aria-hidden="true"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 20 20"
              fill="currentColor"
            >
              <path
                fillRule="evenodd"
                d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                clipRule="evenodd"
              />
            </svg>
          </span>
        </div>

        {error && (
          <p
            id={`${selectId}-error`}
            role="alert"
            className="flex items-center gap-1.5 text-xs font-medium text-red-600"
          >
            <svg
              className="h-3.5 w-3.5 shrink-0"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-8-5a.75.75 0 01.75.75v4.5a.75.75 0 01-1.5 0v-4.5A.75.75 0 0110 5zm0 10a1 1 0 100-2 1 1 0 000 2z"
                clipRule="evenodd"
              />
            </svg>
            <span>{error}</span>
          </p>
        )}

        {helperText && !error && (
          <p id={`${selectId}-helper`} className="text-xs text-slate-500">
            {helperText}
          </p>
        )}
      </div>
    );
  }
);

Select.displayName = "Select";
export default Select;
