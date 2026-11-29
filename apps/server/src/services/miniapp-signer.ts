/**
 * Client for the signing service (ADR 029).
 *
 * The build worker holds a token, never a private key. It sends the canonical
 * manifest bytes to the signer and receives `{keyId, signature}`; the signer
 * decides which key is active, so a rotation needs no worker redeploy.
 *
 * The same module is used by the API-side worker tests; it imports nothing from
 * the compiler and nothing from the signer process.
 */

export type SignerConfig = {
  /** Base URL, e.g. `http://127.0.0.1:4310`. */
  url: string;
  /** `MINIAPP_SIGNER_TOKEN`, sent as a bearer token. */
  token: string;
  /** Per-request deadline; a stuck signer must not stall a build forever. */
  timeoutMs?: number;
};

export type SignerSignature = {
  keyId: string;
  signature: Buffer;
};

export type Signer = {
  /** Sign the canonical manifest; `keyId` is only for explicit rotation tests. */
  sign(canonical: Uint8Array, keyId?: string): Promise<SignerSignature>;
};

/** A signer failure with the code the build row records. */
export class SignerError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "SignerError";
  }
}

export const DEFAULT_SIGNER_TIMEOUT_MS = 5_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Read `MINIAPP_SIGNER_URL` and `MINIAPP_SIGNER_TOKEN`. Both are required
 * together: a half-configured worker must fail at startup, not on the first
 * build. Returns `null` only when neither is set.
 */
export function signerFromEnv(
  env: Record<string, string | undefined> = process.env,
): SignerConfig | null {
  const url = env.MINIAPP_SIGNER_URL?.trim();
  const token = env.MINIAPP_SIGNER_TOKEN?.trim();
  if (!url && !token) return null;
  if (!url) throw new Error("MINIAPP_SIGNER_URL is required when MINIAPP_SIGNER_TOKEN is set.");
  if (!token) throw new Error("MINIAPP_SIGNER_TOKEN is required when MINIAPP_SIGNER_URL is set.");
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    throw new Error("MINIAPP_SIGNER_URL must be an http(s) URL.");
  return { url: url.replace(/\/$/, ""), token };
}

export function httpSigner(config: SignerConfig): Signer {
  const timeout = config.timeoutMs ?? DEFAULT_SIGNER_TIMEOUT_MS;

  return {
    async sign(canonical, keyId) {
      let response: Response;
      try {
        response = await fetch(`${config.url}/internal/sign`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${config.token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            canonical: Buffer.from(canonical).toString("base64"),
            ...(keyId ? { keyId } : {}),
          }),
          signal: AbortSignal.timeout(timeout),
        });
      } catch {
        throw new SignerError("SIGNING_UNAVAILABLE", "The signing service did not answer.");
      }

      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }

      if (!response.ok) {
        const code =
          isRecord(body) && isRecord(body.error) && typeof body.error.code === "string"
            ? body.error.code
            : "SIGNING_REFUSED";
        throw new SignerError(code, `The signing service refused the request (${response.status}).`);
      }

      if (
        !isRecord(body) ||
        typeof body.keyId !== "string" ||
        body.keyId === "" ||
        typeof body.signature !== "string"
      )
        throw new SignerError("SIGNING_REFUSED", "The signing service returned an invalid response.");
      const signature = Buffer.from(body.signature, "base64");
      if (signature.length !== 64)
        throw new SignerError("SIGNING_REFUSED", "The signing service returned an invalid signature.");
      return { keyId: body.keyId, signature };
    },
  };
}
