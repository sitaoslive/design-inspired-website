import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/console/muse")({
  beforeLoad: () => {
    throw redirect({ to: "/console/trinity", replace: true });
  },
});
