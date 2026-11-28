# ADR-003: Deploy via Arcane

| Field | Value |
|---|---|
| ID | ADR-003 |
| Title | Deploy via Arcane |
| Status | Accepted |
| Date | 2026-11-28 (created) · accepted: 2026-11-28 |
| Approval | given on 2026-11-28 by the project owner (in chat) |
| Supersedes | ADR-002 |
| Superseded by | – |
| Related | ES-ADR-012, ES-ADR-016, ES-ADR-017, ES-ADR-008, `API-6`, `SEC-1`, LL-049 |

## Context

ES-ADR-016 (accepted 2026-11-28) replaces Portainer with Arcane for all Docker projects and
supersedes ES-ADR-015, which ADR-002 implemented. ES-ADR-017 (accepted 2026-11-28) confirms a
deploy by a source fingerprint instead of a build number, because neither Portainer CE nor Arcane
passes webhook parameters to the build. Arcane runs on the home server; its webhook answers
`202` immediately and the build follows. Arcane is reachable only in the home network or over
Tailscale and serves plain HTTP there (ES-ADR-016).

## Problem

How does VOJAĜO go live under Arcane, and what changes compared with ADR-002?

## Decision

1. VOJAĜO follows ES-ADR-016 and ES-ADR-017. The only way to deploy is still `npm run deploy`
   (`scripts/deploy.mjs`), started manually on the owner's go-ahead.
2. The project is an Arcane project with Git sync from `main`, automatic sync off. Its
   webhook (target `gitops`, action `sync`) is called by the script.
3. `local/deploy.env` uses neutral names: `DEPLOY_WEBHOOK_URL`, `DEPLOY_TLS_FINGERPRINT`
   (only for `https://`), `APP_URL`, optionally `DEPLOY_TIMEOUT_MINUTES` (default 20).
4. `http://` is allowed only for home-network and Tailscale IP addresses; anything else needs
   `https://` with a pinned certificate fingerprint.
5. The script confirms the deploy by the source fingerprint (Quellstand) and records it in
   `local/last-deploy.json`.
6. Until the project is moved to Arcane, the same script still works with the Portainer webhook.

## Alternatives considered

1. **Stay on ADR-002 (Portainer)** – contradicts the accepted ES-ADR-016.
2. **Arcane API with a scoped API key instead of the webhook** – allowed by ES-ADR-016 only if
   the webhook is missing; it is present in Arcane v3.2.0.

## Reasoning

Only the receiver of the trigger changes; checks, confirmation and the fingerprint check stay as
they are, so the deploy remains one command.

## Positive consequences

- Same command and checks as before; the move to Arcane is a change in `local/deploy.env`.

## Negative consequences

- The webhook token travels unencrypted inside the home network when `http://` is used.
- Every deploy rebuilds both images and restarts the GPS receiver.

## Risks

- **Build takes longer than the wait time.** – Default 20 minutes; adjust
  `DEPLOY_TIMEOUT_MINUTES` after the first deploys.
- **Volume or network names change when moving from Portainer to Arcane**, so data seems lost
  or `TRUSTED_PROXY_IPS` no longer matches. – Keep the compose project name; the network range
  is pinned in `docker-compose.yml`; check data and the proxy address after the move.

## Scope

VOJAĜO production.

## Possible exceptions

None. An emergency deploy without the script is a deviation and is noted afterwards in this
file.
