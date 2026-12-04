/**
 * components/ui/Badge.tsx
 *
 * Semantic status & label badge primitive.
 * Always pairs colour with readable text (and optional indicator dot)
 * so status is never communicated by colour alone.
 */

import React from "react";

type BadgeVariant = "primary" | "teal" | "success" | "warning" | "danger" | "neutral";

interface BadgeProps {
  variant?: BadgeVariant;
  dot?: boolean;
  children: React.ReactNode;
  className?: string;
}

const BADGE_STYLES: Record<BadgeVariant, string> = {
  primary: "bg-blue-50 text-blue-700 border-blue-200",
  teal: "bg-teal-50 text-teal-700 border-teal-200",
  success: "bg-green-50 text-green-700 border-green-200",
  warning: "bg-amber-50 text-amber-800 border-amber-200",
  danger: "bg-red-50 text-red-700 border-red-200",
  neutral: "bg-slate-100 text-slate-700 border-slate-200",
};

const DOT_STYLES: Record<BadgeVariant, string> = {
  primary: "bg-blue-600",
  teal: "bg-teal-600",
  success: "bg-green-600",
  warning: "bg-amber-500",
  danger: "bg-red-600",
  neutral: "bg-slate-500",
};

export default function Badge({
  variant = "neutral",
  dot = false,
  children,
  className = "",
}: BadgeProps) {
  return (
    <span
      className={[
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5",
        "text-xs font-medium whitespace-nowrap",
        BADGE_STYLES[variant],
        className,
      ]
        .join(" ")
        .trim()}
    >
      {dot && (
        <span
          className={`h-1.5 w-1.5 rounded-full ${DOT_STYLES[variant]}`}
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  );
}
