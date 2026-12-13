// HMAC-SHA256 signing and verification using Web Crypto (works in Node 20+ and Cloudflare Workers).

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    const av = a[i];
    const bv = b[i];
    if (av === undefined || bv === undefined) return false;
    diff |= av ^ bv;
  }
  return diff === 0;
}

async function computeHmacHex(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return toHex(new Uint8Array(sig));
}

export async function signHmac(
  body: string,
  secret: string,
  t = Math.floor(Date.now() / 1000),
): Promise<string> {
  const mac = await computeHmacHex(`${t}.${body}`, secret);
  return `t=${t},v1=${mac}`;
}

export async function verifyHmac(
  header: string | null,
  body: string,
  secret: string,
  toleranceSec = 300,
  now = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!header || !secret) return false;

  let tStr: string | undefined;
  let v1: string | undefined;
  for (const segment of header.split(",")) {
    const eqIdx = segment.indexOf("=");
    if (eqIdx === -1) continue;
    const k = segment.slice(0, eqIdx).trim();
    const v = segment.slice(eqIdx + 1).trim();
    if (k === "t") tStr = v;
    if (k === "v1") v1 = v;
  }

  const t = Number(tStr);
  if (!Number.isFinite(t) || !v1 || Math.abs(now - t) > toleranceSec) {
    return false;
  }

  const expectedHex = await computeHmacHex(`${t}.${body}`, secret);
  const actualBytes = fromHex(v1);
  const expectedBytes = fromHex(expectedHex);
  if (!actualBytes || !expectedBytes) return false;

  return timingSafeEqualBytes(actualBytes, expectedBytes);
}
