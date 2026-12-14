import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) {
      const business =
        location.pathname === "/account" &&
        new URLSearchParams(location.searchStr).get("view") === "business";
      throw redirect({ to: "/auth", search: business ? { view: "business" } : {} });
    }
  },
  component: () => <Outlet />,
});
