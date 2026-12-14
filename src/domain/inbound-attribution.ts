// Allow campaign labels, not arbitrary URLs, tracking IDs or personal data.
const fields = ["utm_source", "utm_medium", "utm_campaign", "utm_content"] as const;

export function cleanAttribution(input: Record<string, unknown>) {
  const result: Record<string, string> = {};
  for (const key of fields) {
    const value = input[key];
    if (typeof value === "string" && /^[a-zA-Z0-9 _.-]{1,100}$/.test(value.trim())) {
      result[key] = value.trim().toLowerCase();
    }
  }
  return result;
}
