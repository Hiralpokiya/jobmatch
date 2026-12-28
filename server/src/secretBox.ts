// Encrypts secrets before they go into the database (the Gmail refresh token).
// AES-256-GCM: encrypted AND tamper-proof (changing one byte makes decrypt fail).
// The 32-byte key lives in server/.cache/token.key (git-ignored, readable only by you),
// so a copy of the database alone can't be used to read anyone's Gmail.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";

export interface SecretBox {
  seal(plain: string): string;
  open(sealed: string): string;
}

export function secretBox(key: Buffer): SecretBox {
  if (key.length !== 32) throw new Error("Encryption key must be 32 bytes");
  return {
    seal(plain) {
      const iv = randomBytes(12); // never reuse an IV with the same key
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
      return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(".");
    },
    open(sealed) {
      const [v, iv, tag, data] = sealed.split(".");
      if (v !== "v1" || !iv || !tag || !data) throw new Error("Unreadable secret");
      const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
      decipher.setAuthTag(Buffer.from(tag, "base64"));
      return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
    },
  };
}

// The 32-byte key from TOKEN_ENCRYPTION_KEY: 64 hex characters are used as-is; any other secret
// (e.g. one a host generates) is turned into 32 bytes with SHA-256.
export function keyFromSecret(secret: string): Buffer {
  return /^[0-9a-f]{64}$/i.test(secret) ? Buffer.from(secret, "hex") : createHash("sha256").update(secret).digest();
}

// TOKEN_ENCRYPTION_KEY wins if set (needed when hosted: the disk is wiped on every deploy);
// otherwise a key is made once and kept in the file.
export async function loadSecretBox(file = new URL("../.cache/token.key", import.meta.url)): Promise<SecretBox> {
  const fromEnv = process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (fromEnv) return secretBox(keyFromSecret(fromEnv));
  let hex = (await readFile(file, "utf8").catch(() => "")).trim();
  if (!hex) {
    hex = randomBytes(32).toString("hex");
    await mkdir(new URL("./", file), { recursive: true });
    await writeFile(file, hex, { mode: 0o600 });
  }
  return secretBox(Buffer.from(hex, "hex"));
}
