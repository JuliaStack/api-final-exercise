import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { UserController } from "../controllers/user-controller";
import { buildTokenRequestData } from "../test-data/user-data";
import type { UserFields } from "../types/user";
import { isTokenExpired } from "../utils";

type Credentials = Pick<UserFields, "email" | "password">;

// The cache file holds the token together with the server it came from.
type TokenCache = { access_token: string; baseURL?: string };

// Gets an access token for one user and caches it in a file,
// so all tests and workers share it instead of requesting their own.
export class AuthHelper {
  private readonly tokenFile: string;

  constructor(
    private readonly users: UserController,
    private readonly credentials: Credentials,
    // The server the token is for: another server (another JWT_SECRET)
    // rejects it, so a token cached for another baseURL is not reused.
    private readonly baseURL: string | undefined,
  ) {
    const safeEmail = credentials.email.replace(/[^a-z0-9_-]/gi, "_");
    this.tokenFile = `.auth/token-${safeEmail}.json`;
  }

  // The cached token if it is for this baseURL and still valid, otherwise a new one.
  async getToken(): Promise<string> {
    return this.readCache() ?? this.refreshToken();
  }

  // Always requests a new token and caches it.
  private async refreshToken(): Promise<string> {
    const response = await this.users.getToken(
      buildTokenRequestData(this.credentials),
    );
    const { access_token } = await response.json();
    if (typeof access_token !== "string" || !access_token) {
      throw new Error(
        `No access_token in the token response for ${this.credentials.email}`,
      );
    }
    this.writeCache(access_token);
    return access_token;
  }

  private readCache(): string | undefined {
    try {
      const { access_token, baseURL }: TokenCache = JSON.parse(
        readFileSync(this.tokenFile, "utf-8"),
      );
      if (baseURL !== this.baseURL || isTokenExpired(access_token)) {
        return undefined;
      }
      return access_token;
    } catch {
      return undefined; // missing or unreadable file
    }
  }

  private writeCache(accessToken: string) {
    const cache: TokenCache = {
      access_token: accessToken,
      baseURL: this.baseURL,
    };
    // Write and rename, so parallel workers never read a half-written file.
    mkdirSync(dirname(this.tokenFile), { recursive: true });
    const tmpFile = `${this.tokenFile}.${process.pid}.tmp`;
    writeFileSync(tmpFile, JSON.stringify(cache));
    renameSync(tmpFile, this.tokenFile);
  }
}
