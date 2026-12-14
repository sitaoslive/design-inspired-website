import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/start")({
  beforeLoad: () => {
    throw redirect({ to: "/auth" });
  },
  component: () => null,
  head: () => ({
    meta: [
      { title: "Meet Trinity AI" },
      { name: "robots", content: "noindex" },
    ],
  }),
});
