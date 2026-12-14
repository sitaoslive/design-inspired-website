export function decodeBase64(value: string, maxBytes: number): Uint8Array {
  if (
    !Number.isSafeInteger(maxBytes) ||
    maxBytes <= 0 ||
    value.length === 0 ||
    value.length > Math.ceil(maxBytes / 3) * 4 ||
    value.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(value)
  ) {
    throw new Error("Invalid file data or file exceeds the allowed size");
  }

  let binary: string;
  try {
    binary = atob(value);
  } catch {
    throw new Error("Invalid base64 file data");
  }

  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) {
    throw new Error("File size must be between 1 byte and the allowed maximum");
  }
  return bytes;
}

export function hasBytePrefix(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}

export function readAscii(bytes: Uint8Array, start: number, end: number): string {
  return new TextDecoder().decode(bytes.subarray(start, end));
}

export function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}
