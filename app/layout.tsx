/**
 * app/layout.tsx
 *
 * Root layout for the entire application.
 * Every page is wrapped in this component.
 * Kept minimal to avoid coupling layout to any feature.
 */

import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PRMS — Patient Record Management System",
  description:
    "Clinical Patient Record Management System for patient registration, record search, care administration, and reporting.",
};

interface RootLayoutProps {
  children: React.ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 font-sans text-slate-900 antialiased selection:bg-blue-100 selection:text-blue-900">
        {children}
      </body>
    </html>
  );
}
