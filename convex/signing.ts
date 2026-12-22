// One scheme for both directions: HMAC-SHA256 (hex) over the exact request body.
// The body carries `sentAt`, so an old request cannot be replayed later.
export const SIGNATURE_HEADER = "x-lendloop-signature";
const MAX_AGE_MS = 5 * 60 * 1000;

const importKey = (secret: string) =>
  crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );

export async function sign(secret: string, body: string) {
  const mac = await crypto.subtle.sign("HMAC", await importKey(secret), new TextEncoder().encode(body));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Returns the parsed body, or null when the request must be rejected.
export async function verify(secret: string, request: Request) {
  const body = await request.text();
  const hex = request.headers.get(SIGNATURE_HEADER) ?? "";
  if (!secret || !/^[0-9a-f]{64}$/.test(hex)) return null;

  const signature = Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16));
  // subtle.verify compares in constant time.
  const valid = await crypto.subtle.verify("HMAC", await importKey(secret), signature, new TextEncoder().encode(body));
  if (!valid) return null;

  const data = JSON.parse(body);
  const fresh = Math.abs(Date.now() - data.sentAt) < MAX_AGE_MS;
  // The signed path stops a request for one endpoint being replayed on another.
  return fresh && data.path === new URL(request.url).pathname ? data : null;
}
