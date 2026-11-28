# ADR-002: Deploy via the Portainer webhook

| Field | Value |
|---|---|
| ID | ADR-002 |
| Title | Deploy via the Portainer webhook |
| Status | Superseded |
| Date | 2026-11-28 (created) · accepted: 2026-11-28 |
| Approval | given on 2026-11-28 by the project owner (in chat) |
| Supersedes | – |
| Superseded by | ADR-003 (2026-11-28) |
| Related | ES-ADR-012, ES-ADR-015, `API-6`, `SEC-1` |

## Context

ES-ADR-015 (accepted 2026-11-28) sets the deploy path for all Docker projects: a Portainer Git
stack built from `main`, updated only by its webhook, and triggered only by the project's deploy
script. Until now VOJAĜO was deployed by a private script in `local/` over SSH and
`docker compose`, because the Git token in Portainer had expired. That path was not visible in
the repository.

## Problem

How does VOJAĜO go live, and what does it do differently from ES-ADR-015?

## Decision

1. VOJAĜO follows ES-ADR-015. The only way to deploy is `npm run deploy`
   (`scripts/deploy.mjs`); it is started manually, never by CI or a merge.
2. Settings live in `local/deploy.env` (template: `local.example/deploy.env.example`):
   webhook URL, the SHA-256 fingerprint of Portainer's certificate, and the app address used
   for the check after deploying.
3. The repository is public, so the Portainer stack needs no Git token.
4. The old private SSH script is no longer used.
5. No deviations from ES-ADR-015.

## Alternatives considered

1. **Keep the private SSH script** – it rebuilt the GPS receiver only when its files changed,
   but it is not in the repository, bypasses Portainer and is a second deploy path
   (ES-ADR-012).
2. **Move the SSH script into the repository** – visible, but still bypasses Portainer and
   contradicts ES-ADR-015.

## Reasoning

One documented command, the same as in every other Docker project, and Portainer shows the
real state of the stack.

## Positive consequences

- Anyone working on the project finds the deploy in `CLAUDE.md` and README.
- Checks before and after every deploy (ES-ADR-012).

## Negative consequences

- Every deploy restarts the GPS receiver (`ingest`) as well.

## Risks

- **Positions lost during the `ingest` restart.** Teltonika devices are assumed to resend
  unacknowledged records; OsmAnd apps are not verified. – After the first deploy, check the
  logbook for a gap at the deploy time.
- **Portainer ignores BUILD_NUMBER/BUILD_COMMIT from the webhook** (unverified, ES-ADR-015).
  – The first deploy shows it; then the check needs the fallback described there.

## Scope

VOJAĜO production.

## Possible exceptions

None. An emergency deploy without the script is a deviation and is noted afterwards in this
file.
