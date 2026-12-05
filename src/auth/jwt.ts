import crypto from "node:crypto";

const JWT_SECRET =
  process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? process.env.JWT_SECRET.trim()
    : crypto.randomBytes(32).toString("hex");

export interface JwtClaims {
  sub: number;
  email: string;
  name: string;
  iat: number;
  exp: number;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf-8") : input;
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(input: string): Buffer {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return Buffer.from(normalized, "base64");
}

export function signJwtToken(
  payload: { sub: number; email: string; name: string },
  expiresInSeconds = 60 * 60 * 24 * 7
): { token: string; expiresAt: string } {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + expiresInSeconds;
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64UrlEncode(
    JSON.stringify({
      sub: payload.sub,
      email: payload.email,
      name: payload.name,
      iat: now,
      exp,
    })
  );
  const signingInput = `${header}.${body}`;
  const sig = crypto.createHmac("sha256", JWT_SECRET).update(signingInput).digest();
  const token = `${signingInput}.${base64UrlEncode(sig)}`;
  return { token, expiresAt: new Date(exp * 1000).toISOString() };
}

export function verifyJwtToken(token: string): JwtClaims | null {
  try {
    const parts = token.trim().split(".");
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlDecode(headerB64).toString("utf-8")) as {
      alg?: string;
      typ?: string;
    };
    if (header.alg !== "HS256") return null;

    const expectedSig = crypto
      .createHmac("sha256", JWT_SECRET)
      .update(`${headerB64}.${payloadB64}`)
      .digest();
    const actualSig = base64UrlDecode(sigB64);
    if (expectedSig.length !== actualSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, actualSig)) return null;

    const claims = JSON.parse(base64UrlDecode(payloadB64).toString("utf-8")) as Partial<JwtClaims>;
    if (
      typeof claims.sub !== "number" ||
      !Number.isInteger(claims.sub) ||
      typeof claims.exp !== "number" ||
      typeof claims.email !== "string"
    ) {
      return null;
    }
    if (claims.exp <= Math.floor(Date.now() / 1000)) return null;
    return claims as JwtClaims;
  } catch {
    return null;
  }
}
