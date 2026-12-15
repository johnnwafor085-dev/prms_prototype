import { connectToDatabase } from "@/lib/mongodb";
import { isDemoMode } from "@/lib/demoMode";

export async function register(): Promise<void> {
  if (!isDemoMode()) return;
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    throw new Error("DEMO_MODE requires the Node.js runtime.");
  }
  await connectToDatabase();
}
