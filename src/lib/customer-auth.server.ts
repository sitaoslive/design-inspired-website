import { getRequest } from "@tanstack/react-start/server";
import {
  enforceSessionInactivity,
  getConsoleAdminClient,
} from "@/services/supabase-console.server";

export async function requireCustomerUserId(): Promise<string> {
  const request = getRequest();
  const authHeader = request?.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new Error("Please sign in first");
  }
  const token = authHeader.slice("Bearer ".length).trim();
  const db = getConsoleAdminClient();
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) {
    throw new Error("Invalid session");
  }
  await enforceSessionInactivity(db, data.user.id, token);
  return data.user.id;
}
