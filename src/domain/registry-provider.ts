export const REGISTRY_PROVIDERS = [
  "neokens",
  "openai",
  "anthropic",
  "openrouter",
  "wokey",
] as const;
export type RegistryProvider = (typeof REGISTRY_PROVIDERS)[number];

export function isRegistryProvider(value: string): value is RegistryProvider {
  return REGISTRY_PROVIDERS.some((provider) => provider === value);
}

export function registryModelKey(provider: string, model: string): string {
  return JSON.stringify([provider, model]);
}

// A timeout, invalid response or 5xx is not proof that the vendor did not bill.
export function isDefiniteProviderRejection(status: number): boolean {
  return [400, 401, 402, 403, 404, 422, 429].includes(status);
}
