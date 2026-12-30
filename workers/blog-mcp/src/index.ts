import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { ACCESS_TOKEN_TTL_S, handleAuth, refreshUpstream } from "./auth";
import type { Env, Props } from "./env";
import { GitHub, GitHubAuthError } from "./github";
import { INSTRUCTIONS } from "./instructions";
import { handleMcp } from "./mcp";
import { createTools } from "./tools";
import { handleUpload } from "./upload";

/** /mcp — only reached with a valid access token; ctx.props is the teammate's grant. */
const mcpHandler = {
  async fetch(req: Request, env: Env, ctx: ExecutionContext & { props: Props }): Promise<Response> {
    const props = ctx.props;
    const tools = createTools({
      // Blob texts are cached in KV by content hash, so repeat reads cost no GitHub subrequests.
      gh: new GitHub(props.token, fetch, env.OAUTH_KV),
      kv: env.OAUTH_KV,
      user: { id: props.id, login: props.login },
      repo: env.REPO,
      site: env.SITE,
      publicUrl: env.PUBLIC_URL,
      signingKey: env.UPLOAD_SIGNING_KEY,
    });
    try {
      return await handleMcp(req, tools, { instructions: INSTRUCTIONS });
    } catch (e) {
      if (!(e instanceof GitHubAuthError)) throw e;
      // GitHub rejected the stored token: make Claude refresh, which re-checks
      // GitHub and, if access is really gone, sends the user back to sign in.
      return new Response(JSON.stringify({ error: "invalid_token", error_description: e.message }), {
        status: 401,
        headers: {
          "Content-Type": "application/json",
          "WWW-Authenticate": `Bearer error="invalid_token", error_description="GitHub sign-in expired", resource_metadata="${env.PUBLIC_URL}/.well-known/oauth-protected-resource/mcp"`,
        },
      });
    }
  },
};

/** Everything that isn't /mcp or the OAuth endpoints the provider owns. */
const defaultHandler = {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/authorize" || url.pathname === "/callback") return handleAuth(req, env);
    if (url.pathname.startsWith("/upload/")) {
      return handleUpload(req, url.pathname.slice("/upload/".length), { kv: env.OAUTH_KV, signingKey: env.UPLOAD_SIGNING_KEY });
    }
    if (url.pathname === "/") {
      return new Response(
        "Lidr Blog connector for Claude. Add https://mcp.lidr.io/mcp as a custom connector in Claude's settings.",
        { headers: { "Content-Type": "text/plain; charset=utf-8" } },
      );
    }
    return new Response("Not found", { status: 404 });
  },
};

const provider = new OAuthProvider<Env>({
  apiRoute: "/mcp",
  apiHandler: mcpHandler as never,
  defaultHandler: defaultHandler as never,
  authorizeEndpoint: "/authorize",
  tokenEndpoint: "/oauth/token",
  clientRegistrationEndpoint: "/oauth/register",
  clientIdMetadataDocumentEnabled: true,
  scopesSupported: ["blog"],
  resourceMetadata: {
    resource: "https://mcp.lidr.io/mcp",
    authorization_servers: ["https://mcp.lidr.io"],
    resource_name: "Lidr Blog",
  },
  accessTokenTTL: ACCESS_TOKEN_TTL_S,
  // GitHub refresh tokens last 6 months; don't force a reconnect every 30 days.
  refreshTokenTTL: 180 * 24 * 3600,
  tokenExchangeCallback: async (opts) => refreshUpstream({ grantType: opts.grantType, props: opts.props as Props, env: opts.env }),
});

export default provider;
