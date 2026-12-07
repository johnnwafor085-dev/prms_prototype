"use client";

import { createContext } from "react";
import { UserRole } from "@/types";

export const DashboardRoleContext = createContext<UserRole | null>(null);
