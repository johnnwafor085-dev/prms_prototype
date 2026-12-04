/**
 * components/ui/LogoutButton.tsx
 *
 * Logout trigger — Client Component.
 * Calls POST /api/auth/logout and redirects to /login.
 */

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LOGIN_ROUTE } from "@/utils/constants";

interface LogoutButtonProps {
  className?: string;
  compact?: boolean;
}

export default function LogoutButton({
  className = "",
  compact = false,
}: LogoutButtonProps) {
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  async function handleLogout(): Promise<void> {
    setIsLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push(LOGIN_ROUTE);
      router.refresh();
    }
  }

  return (
    <button
      type="button"
      onClick={handleLogout}
      disabled={isLoggingOut}
      aria-label="Sign out"
      className={[
        "inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium",
        "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
        "transition-colors duration-150 disabled:opacity-50",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600",
        className,
      ]
        .join(" ")
        .trim()}
    >
      <svg
        className="h-4 w-4 shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
        />
      </svg>
      {!compact && <span>{isLoggingOut ? "Signing out..." : "Sign out"}</span>}
    </button>
  );
}
