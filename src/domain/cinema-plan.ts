import { z } from "zod";
export const cinemaSceneSchema = z.object({
  sceneNumber: z.number().int().min(1).max(20),
  title: z.string().min(1).max(200),
  prompt: z.string().min(1).max(8000),
  durationSec: z.number().int().min(1).max(60),
  status: z.enum(["planned", "generating", "ready", "approved", "rejected"]),
  startFrameRef: z.string().optional(),
  endFrameRef: z.string().optional(),
  rejectionReason: z.string().optional(),
});
export type CinemaScene = z.infer<typeof cinemaSceneSchema>;
export function buildCinemaDraft(brief: string, identity: string): CinemaScene[] {
  const beats = [
    ["Opening hook", "Establish the setting and the audience's reason to watch."],
    ["Product reveal", "Reveal the product or service using a clear hero shot."],
    ["Experience", "Show the intended use or benefit without inventing claims."],
    ["Closing action", "Finish with the approved brand and call to action."],
  ];
  return beats.map(([title, beat], i) => ({
    sceneNumber: i + 1,
    title: title!,
    prompt: [beat, brief, identity].filter(Boolean).join("\n").slice(0, 8000),
    durationSec: 5,
    status: "planned",
  }));
}
