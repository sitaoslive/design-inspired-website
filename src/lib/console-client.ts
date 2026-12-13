import { supabase } from "@/integrations/supabase/client";

export async function getConsoleAuthHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error("Please sign in to access the Trinity Studio Console");
  }
  return {
    Authorization: `Bearer ${token}`,
  };
}
