import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/studio")({
  beforeLoad: () => {
    throw redirect({ to: "/account" });
  },
  component: () => null,
  head: () => ({
    meta: [
      { title: "Trinity Business OS" },
      { name: "robots", content: "noindex" },
    ],
  }),
});
