import type { OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";

interface Saved {
  client?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  verifier?: string;
}

/** An MCP OAuth client whose registration and tokens live in a JSON file, shared by the test scripts. */
export class FileAuthProvider implements OAuthClientProvider {
  onRedirect: (url: URL) => Promise<void> | void = (url) => { throw new Error(`Authorization needed: run scripts/e2e/mcp-harness.ts (${url})`); };

  constructor(private file: string, private redirect: string, private name = "create test client") {}

  private async read(): Promise<Saved> {
    const f = Bun.file(this.file);
    return (await f.exists()) ? ((await f.json()) as Saved) : {};
  }

  private async write(patch: Partial<Saved>) {
    await Bun.write(this.file, JSON.stringify({ ...(await this.read()), ...patch }, null, 2));
  }

  get redirectUrl() {
    return this.redirect;
  }

  get clientMetadata(): OAuthClientMetadata {
    return { client_name: this.name, redirect_uris: [this.redirect], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none", scope: "fonts offline_access" };
  }

  async clientInformation() {
    return (await this.read()).client;
  }

  async saveClientInformation(client: OAuthClientInformationMixed) {
    await this.write({ client });
  }

  async tokens() {
    return (await this.read()).tokens;
  }

  async saveTokens(tokens: OAuthTokens) {
    await this.write({ tokens });
  }

  async redirectToAuthorization(url: URL) {
    await this.onRedirect(url);
  }

  async saveCodeVerifier(verifier: string) {
    await this.write({ verifier });
  }

  async codeVerifier() {
    const v = (await this.read()).verifier;
    if (!v) throw new Error("No PKCE verifier saved");
    return v;
  }
}
