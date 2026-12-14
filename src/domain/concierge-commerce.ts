import type { AgencyInbound } from "./agency-inbox";

export type ConciergeProduct = { code: string; name: string; scope: string; priceCents: number };
export function commercialConciergeReply(input: {
  text: string;
  channel: AgencyInbound["channel"];
  products: ConciergeProduct[];
  origin: string;
}) {
  if (input.channel === "instagram_comment") return null;
  const t = input.text
    .trim()
    .toLowerCase()
    .replace(/[?!.,]+$/g, "")
    .trim();
  const es = /^(precio|cu[aá]nto|quiero|comprar|necesito|tienen|hacen|presupuesto)/.test(t);
  const website =
    /^(?:(?:how much (?:is|for) (?:a )?|price of (?:a )?|website price|i want (?:a )?|i need (?:a )?|buy (?:a )?)(?:website|web site|website express)?|(?:precio (?:de |del )?|cu[aá]nto cuesta (?:una )?|quiero (?:una )?|comprar (?:una )?|necesito (?:una )?)(?:p[aá]gina web|sitio web|website))$/.test(
      t,
    );
  const marketing =
    /^(?:marketing kit price|content kit price|how much is (?:the )?(?:marketing|content) kit|i want (?:a |the )?(?:marketing|content) kit|buy (?:the )?(?:marketing|content) kit|precio (?:del |de )?(?:kit de marketing|kit de contenido)|quiero (?:el |un )?(?:kit de marketing|kit de contenido))$/.test(
      t,
    );
  const budget =
    /^(?:my budget is|i have|mi presupuesto es|tengo)\s*(?:usd\s*)?\$?\s*(\d{1,5})(?:\.(\d{1,2}))?\s*(?:usd|dollars|d[oó]lares)?$/.exec(
      t,
    );
  if (!website && !marketing && !budget) return null;
  if (!input.products.length) return null;
  const url = new URL("/account", input.origin);
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const available = input.products.filter(
    (p) =>
      ["website_express", "social_starter"].includes(p.code) &&
      Number.isSafeInteger(p.priceCents) &&
      p.priceCents > 0,
  );
  const cents = budget ? Number(budget[1]) * 100 + Number((budget[2] ?? "").padEnd(2, "0")) : null;
  // A bare budget does not reveal which service the customer wants. Ask rather than force a product.
  if (cents !== null) {
    const options = available.filter((p) => p.priceCents <= cents);
    if (!options.length)
      return es
        ? "Gracias por decirme tu presupuesto. ¿Buscas contenido o una página web? Así puedo ayudarte a encontrar una opción adecuada sin prometerte algo fuera de alcance."
        : "Thanks for sharing your budget. Are you looking for content or a website? I can help find a suitable scope without promising something we can't deliver.";
    const summary = options
      .map((p) => p.name + " · $" + (p.priceCents / 100).toFixed(2) + " USD")
      .join("; ");
    return es
      ? "Dentro de ese presupuesto tenemos: " +
          summary +
          ". ¿Cuál te interesa? Puedes revisar el alcance en " +
          url.href
      : "Here are the options within that budget: " +
          summary +
          ". Which fits what you're looking for? Review the scope at " +
          url.href;
  }
  const p = available.find((p) => p.code === (website ? "website_express" : "social_starter"));
  if (!p) return null;
  const price = "$" + (p.priceCents / 100).toFixed(2) + " USD";
  return es
    ? p.name +
        " cuesta " +
        price +
        " en un solo pago. " +
        (website
          ? "Incluye un archivo HTML de una página adaptable a móviles, sin dominio ni alojamiento."
          : "Incluye diez publicaciones personalizadas en formato digital, con ideas, textos y calendario.") +
        " Puedes personalizarlo y revisar el alcance antes de pagar aquí: " +
        url.href
    : p.name +
        " is " +
        price +
        " as a one-time purchase. " +
        (website
          ? "You get a responsive one-page HTML file; hosting and domain aren't included."
          : "You get ten tailored post concepts, hooks, captions and a calendar in a digital file.") +
        " Personalize it and review the scope before paying here: " +
        url.href;
}
