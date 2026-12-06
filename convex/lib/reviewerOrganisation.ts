// reviewer and lead writes through workos need the token's organisation to
// be the reviewers' organisation, whose policy requires a second factor.
// authkit puts no second-factor claim in its tokens, so the organisation is
// the backend's evidence of it. the organisation id comes from the
// deployment setting POW_REVIEWERS_ORG_ID; unset, every workos reviewer or
// lead write is refused. other issuers (google, the local test issuer) are
// not affected. no imports, so node tests load it directly.
declare const process: { env: Record<string, string | undefined> };

export const REVIEWERS_ORG_VARIABLE = "POW_REVIEWERS_ORG_ID";
// the same prefix as WORKOS_ISSUER_PREFIX in ./auth.ts (a test holds them equal)
export const WORKOS_ISSUER = "https://api.workos.com/";

export interface OrgIdentity {
  tokenIdentifier: string;
  issuer?: string;
  [claim: string]: unknown;
}

function issuerOf(identity: OrgIdentity): string {
  if (identity.issuer) return String(identity.issuer);
  const token = String(identity.tokenIdentifier ?? "");
  const cut = token.lastIndexOf("|");
  return cut < 0 ? "" : token.slice(0, cut);
}

// the reason a reviewer or lead write is refused, or null when it may proceed
export function reviewerOrganisationRefusal(identity: OrgIdentity | null, env: Record<string, string | undefined> = process.env): string | null {
  if (identity === null) return null;
  if (!issuerOf(identity).startsWith(WORKOS_ISSUER)) return null;
  const wanted = env[REVIEWERS_ORG_VARIABLE];
  if (!wanted) return "Reviewer and lead actions through WorkOS need the reviewers' organisation set on this deployment. Ask the project lead.";
  if (identity.org_id !== wanted) return "Reviewer and lead actions need a sign-in through the reviewers' organisation, which asks for a second factor. Sign out, then sign in again and choose that organisation.";
  return null;
}
