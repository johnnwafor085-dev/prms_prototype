/**
 * components/ui/Card.tsx
 *
 * Reusable surface container primitives for consistent elevation,
 * borders, spacing, and optional hover transitions.
 */

import React from "react";

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  interactive?: boolean;
  children: React.ReactNode;
}

export function Card({
  interactive = false,
  className = "",
  children,
  ...props
}: CardProps) {
  const interactiveStyles = interactive
    ? "transition-all duration-150 hover:border-blue-300 hover:shadow-md"
    : "";

  return (
    <div
      className={`rounded-xl border border-slate-200 bg-white shadow-xs ${interactiveStyles} ${className}`.trim()}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  className = "",
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`border-b border-slate-200 px-6 py-4 ${className}`.trim()}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardTitle({
  className = "",
  children,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2
      className={`text-base font-semibold text-slate-900 ${className}`.trim()}
      {...props}
    >
      {children}
    </h2>
  );
}

export function CardDescription({
  className = "",
  children,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      className={`mt-0.5 text-sm text-slate-500 ${className}`.trim()}
      {...props}
    >
      {children}
    </p>
  );
}

export function CardContent({
  className = "",
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`px-6 py-5 ${className}`.trim()} {...props}>
      {children}
    </div>
  );
}

export function CardFooter({
  className = "",
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`border-t border-slate-200 bg-slate-50/70 px-6 py-4 rounded-b-xl ${className}`.trim()}
      {...props}
    >
      {children}
    </div>
  );
}
