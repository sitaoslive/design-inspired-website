import { appendConsoleEvent, requireWorkspaceMember } from "@/services/supabase-console.server";
import { scoreProspectQualification } from "@/domain/acquisition";
import { requireProspectOwner, requirePublicHttpsUrl } from "./console-prospect-policy.server";

export async function addProspectContact(input: {
  prospectId: string;
  kind: "email" | "contact_form" | "linkedin_company" | "instagram_business";
  value: string;
  sourceUrl: string;
}) {
  const ctx = await requireWorkspaceMember();
  const { data: prospect, error: prospectError } = await ctx.db
    .from("prospects")
    .select("id,domain,status")
    .eq("id", input.prospectId)
    .eq("workspace_id", ctx.workspaceId)
    .maybeSingle();
  if (prospectError || !prospect || ["do_not_contact", "disqualified"].includes(prospect.status))
    throw new Error("Prospect is unavailable for contact enrichment");

  const source = requirePublicHttpsUrl(input.sourceUrl);
  const sourceHost = source.hostname.toLowerCase().replace(/^www\./, "");
  const prospectDomain = String(prospect.domain)
    .toLowerCase()
    .replace(/^www\./, "");
  const companySource = sourceHost === prospectDomain || sourceHost.endsWith("." + prospectDomain);
  const socialSource =
    (input.kind === "linkedin_company" &&
      (sourceHost === "linkedin.com" || sourceHost.endsWith(".linkedin.com"))) ||
    (input.kind === "instagram_business" &&
      (sourceHost === "instagram.com" || sourceHost.endsWith(".instagram.com")));
  if (!companySource && !socialSource)
    throw new Error(
      "Contact evidence must come from the company's own website or its official company social profile",
    );
  const sourceUrl = source.toString();
  const value = input.kind === "email" ? input.value.trim().toLowerCase() : input.value.trim();
  if (!value || value.length > 500) throw new Error("Contact value is required");
  if (input.kind === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value))
    throw new Error("Enter a valid published business email");

  const valuesToCheck = [String(prospect.domain).toLowerCase()];
  if (input.kind === "email") valuesToCheck.push(value, value.split("@")[1] ?? "");
  const { data: suppression, error: suppressionError } = await ctx.db
    .from("suppression_list")
    .select("id")
    .eq("workspace_id", ctx.workspaceId)
    .in("value", valuesToCheck)
    .limit(1)
    .maybeSingle();
  if (suppressionError) throw new Error("Suppression list could not be checked");
  if (suppression) throw new Error("This prospect or contact is on the suppression list");

  const { data: channel, error } = await ctx.db
    .from("contact_channels")
    .insert({
      workspace_id: ctx.workspaceId,
      prospect_id: input.prospectId,
      kind: input.kind,
      value,
      source_url: sourceUrl,
    })
    .select("id")
    .single();
  if (error || !channel) throw new Error("Verified contact channel could not be saved");

  await appendConsoleEvent(ctx.db, {
    workspaceId: ctx.workspaceId,
    actor: "user:" + ctx.userId,
    entity: "prospect",
    entityId: input.prospectId,
    type: "prospect.contact_channel_added",
    payload: { kind: input.kind, sourceUrl },
  });
  return { id: String(channel.id) };
}

export async function qualifyProspect(input: {
  prospectId: string;
  offerCode: string;
  designScore: number;
  opportunityScore: number;
  rationale: string;
}) {
  const ctx = await requireProspectOwner();
  const { data: prospect, error: prospectError } = await ctx.db
    .from("prospects")
    .select("id,domain,segment,status")
    .eq("id", input.prospectId)
    .eq("workspace_id", ctx.workspaceId)
    .maybeSingle();
  if (prospectError || !prospect || ["do_not_contact", "disqualified"].includes(prospect.status))
    throw new Error("Prospect is unavailable for qualification");
  if (
    !Number.isInteger(input.designScore) ||
    input.designScore < 1 ||
    input.designScore > 5 ||
    !Number.isInteger(input.opportunityScore) ||
    input.opportunityScore < 1 ||
    input.opportunityScore > 5 ||
    input.rationale.trim().length < 10 ||
    input.rationale.length > 2000
  )
    throw new Error("Complete both scores and add a reasoned evidence summary");

  const { data: offer, error: offerError } = await ctx.db
    .from("offers")
    .select("code,segment,price_usd_cents,estimated_internal_cost_cents")
    .eq("code", input.offerCode)
    .eq("active", true)
    .in("segment", ["any", prospect.segment])
    .maybeSingle();
  if (offerError || !offer) throw new Error("Select an active offer for this prospect segment");

  const { data: channels, error: channelError } = await ctx.db
    .from("contact_channels")
    .select("value,kind,source_url")
    .eq("workspace_id", ctx.workspaceId)
    .eq("prospect_id", input.prospectId);
  if (channelError) throw new Error("Contact evidence could not be verified");
  const email = (channels ?? []).find((channel) => channel.kind === "email");
  if (!email)
    throw new Error(
      "Add a published business email and its source before qualifying this prospect",
    );
  const emailSource = requirePublicHttpsUrl(String(email.source_url));
  const emailSourceHost = emailSource.hostname.toLowerCase().replace(/^www\./, "");
  const prospectDomain = String(prospect.domain)
    .toLowerCase()
    .replace(/^www\./, "");
  if (emailSourceHost !== prospectDomain && !emailSourceHost.endsWith("." + prospectDomain))
    throw new Error("The published email must be evidenced on the company's own website");

  const suppressionValues = [
    String(prospect.domain).toLowerCase(),
    String(email.value).toLowerCase(),
    String(email.value).split("@")[1] ?? "",
  ];
  const { data: suppression, error: suppressionError } = await ctx.db
    .from("suppression_list")
    .select("id")
    .eq("workspace_id", ctx.workspaceId)
    .in("value", suppressionValues)
    .limit(1)
    .maybeSingle();
  if (suppressionError) throw new Error("Suppression list could not be checked");
  if (suppression) throw new Error("Prospect or email is suppressed and cannot be qualified");

  const qualification = scoreProspectQualification({
    designScore: input.designScore,
    opportunityScore: input.opportunityScore,
    offerSegment: offer.segment,
    prospectSegment: prospect.segment,
    priceUsdCents: offer.price_usd_cents,
    estimatedInternalCostCents: offer.estimated_internal_cost_cents,
  });
  const { fitScore, total, qualified } = qualification;

  const { error: scoreError } = await ctx.db.from("qualification_scores").upsert(
    {
      prospect_id: input.prospectId,
      workspace_id: ctx.workspaceId,
      design_score: input.designScore,
      opportunity_score: input.opportunityScore,
      fit_score: fitScore,
      rationale: input.rationale.trim(),
      model: "owner_review_v1",
    },
    { onConflict: "prospect_id" },
  );
  if (scoreError) throw new Error("Prospect qualification score could not be saved");

  const { error: updateError } = await ctx.db
    .from("prospects")
    .update({
      proposed_offer: offer.code,
      status: qualified ? "qualified" : "new",
      next_action: qualified
        ? "Review the spec-demo brief before queueing the next production step."
        : "Improve evidence, opportunity score or offer margin before qualification.",
    })
    .eq("id", input.prospectId)
    .eq("workspace_id", ctx.workspaceId);
  if (updateError) throw new Error("Prospect score saved but status needs reconciliation");

  await appendConsoleEvent(ctx.db, {
    workspaceId: ctx.workspaceId,
    actor: "user:" + ctx.userId,
    entity: "prospect",
    entityId: input.prospectId,
    type: qualified ? "prospect.qualified_by_owner" : "prospect.scored_by_owner",
    payload: { total, fitScore, offerCode: offer.code, qualified },
  });
  return { total, fitScore, status: qualified ? ("qualified" as const) : ("new" as const) };
}
