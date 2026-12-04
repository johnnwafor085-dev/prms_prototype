/**
 * components/ui/Input.tsx
 *
 * Reusable text input primitive with label, required marker,
 * inline error alert, and helper text support.
 */

import React from "react";

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  startIcon?: React.ReactNode;
}

const BASE_INPUT_STYLES = [
  "block w-full h-10 rounded-lg border bg-white",
  "px-3.5 text-sm text-slate-900",
  "placeholder:text-slate-400",
  "transition-colors duration-150",
  "focus:outline-none focus:ring-2 focus:ring-offset-0",
  "disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed",
].join(" ");

const NORMAL_INPUT_STYLES =
  "border-slate-300 hover:border-slate-400 focus:border-blue-600 focus:ring-blue-600/20";
const ERROR_INPUT_STYLES =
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

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      error,
      helperText,
      startIcon,
      name,
      id,
      required,
      className = "",
      ...props
    },
    ref
  ) => {
    const inputId = id ?? name ?? "";
    const stateStyles = error ? ERROR_INPUT_STYLES : NORMAL_INPUT_STYLES;
    const iconPadding = startIcon ? "pl-10" : "";

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label
            htmlFor={inputId}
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
          {startIcon && (
            <span
              className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-400"
              aria-hidden="true"
            >
              {startIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            name={name}
            required={required}
            className={`${BASE_INPUT_STYLES} ${stateStyles} ${iconPadding} ${className}`.trim()}
            aria-invalid={!!error}
            aria-required={required || undefined}
            aria-describedby={getDescribedBy(inputId, error, helperText)}
            {...props}
          />
        </div>

        {error && (
          <p
            id={`${inputId}-error`}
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
          <p id={`${inputId}-helper`} className="text-xs text-slate-500">
            {helperText}
          </p>
        )}
      </div>
    );
  }
);

Input.displayName = "Input";
export default Input;
