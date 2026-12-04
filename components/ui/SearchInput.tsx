/**
 * components/ui/SearchInput.tsx
 *
 * Reusable prominent search field with leading search icon and
 * accessible clear action button.
 */

"use client";

import React from "react";

interface SearchInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> {
  label?: string;
  onClear?: () => void;
}

export default function SearchInput({
  label,
  value,
  onClear,
  id = "search-input",
  name = "query",
  className = "",
  ...props
}: SearchInputProps) {
  const hasValue = typeof value === "string" && value.length > 0;

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={id} className="text-sm font-medium text-slate-700">
          {label}
        </label>
      )}
      <div className="relative">
        <span
          className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-slate-400"
          aria-hidden="true"
        >
          <svg
            className="h-4 w-4"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 105.64 5.64a7.5 7.5 0 0011.01 11.01z"
            />
          </svg>
        </span>

        <input
          id={id}
          name={name}
          type="text"
          value={value}
          className={[
            "block w-full h-10 rounded-lg border border-slate-300 bg-white",
            "pl-10 pr-9 text-sm text-slate-900 placeholder:text-slate-400",
            "transition-colors duration-150",
            "hover:border-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20",
            className,
          ]
            .join(" ")
            .trim()}
          {...props}
        />

        {hasValue && onClear && (
          <button
            type="button"
            onClick={onClear}
            aria-label="Clear search query"
            className="absolute inset-y-0 right-2 flex items-center rounded-md px-1.5 text-slate-400 transition-colors hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
