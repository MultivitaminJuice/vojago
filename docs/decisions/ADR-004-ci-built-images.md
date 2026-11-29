# ADR-004: Images built by the CI

| Field | Value |
|---|---|
| ID | ADR-004 |
| Title | Images built by the CI |
| Status | Accepted |
| Date | 2026-11-29 (created) · accepted: 2026-11-29 |
| Approval | given on 2026-11-29 by the project owner (in chat) |
| Supersedes | ADR-003, point 5 (confirmation by the source fingerprint) once step 2 is done |
| Superseded by | – |
| Related | ES-ADR-012, ES-ADR-016, ES-ADR-017, ES-ADR-018, `API-6`, `SEC-1`, LL-049 |

## Context

ES-ADR-018 (accepted 2026-11-29) moves building the images of Docker projects from Arcane to
the CI, so that each app can show its build number and commit again. Under Arcane the VOJ
images were built on the server from a clone without `.git`; the app showed only a content
hash and the source fingerprint (ES-ADR-017). The live site was also built without the CARTO
map key (checked 2026-11-29 in the delivered JavaScript: the key is an empty string), so the
map shows watermarks.

## Problem

How are VOJ's images built and published, and what changes for deploys?

## Decision

1. **CI publishes the images.** After a green test job on a push to `main`, the CI builds
   `ghcr.io/multivitaminjuice/vojago-app` and `ghcr.io/multivitaminjuice/vojago-ingest` for
   `linux/amd64` with `BUILD_NUMBER` (`git rev-list --count HEAD`) and `BUILD_COMMIT` (short
   hash) and pushes the tags `<commit>` and `main`. Runs are serialised so an older commit
   never overwrites `main`.
2. **Compose for production** names only `image: …:${IMAGE_TAG:-main}`. Local builds use
   `docker-compose.build.yml` as an override; the pull-request check builds with it too.
3. **Map key at runtime.** The CARTO key is not part of the image. The server writes it into
   the page from its `CARTO_API_KEY` variable, set in the Arcane project like the other
   variables (ES-ADR-018 point 6). No repository secret is needed. It is a browser key,
   visible in every tile URL, and should be restricted to the app's domain at CARTO.
4. **Packages are public**, like the repository; Arcane needs no registry token.
5. **Rollback:** `IMAGE_TAG=<commit>` in the Arcane project, sync, later back to `main`.
6. **Deploy script, in two steps.** Step 1 (this change): deploy only after the CI run for
   the commit is green; the script still confirms by the source fingerprint, which the CI
   builds contain as well. Step 2 (follow-up): the script checks the CI status and the image
   tags itself before the webhook and waits for exactly the commit (ES-ADR-018 point 3); the
   fingerprint stays as an additional identifier.

## Alternatives considered

1. **Keep building on the server** – no build number or commit in the app (ES-ADR-018).
2. **Private packages** – needs a read token in Arcane and its renewal; gains nothing, since the
   repository is public and the images contain no secret.
3. **Map key as a CI secret baked into the image** – an extra setting at GitHub, and a key in
   a public image; rejected by the owner (2026-11-29).
4. **All in one change** – larger and harder to review; the owner chose two steps (2026-11-29).

## Reasoning

The CI already builds both images for every pull request (LL-049); publishing them is a small
step and gives the app its version display back.

## Positive consequences

- "Build 142 · a1b2c3d" in the app again; rollback to any commit.
- The server only pulls; a broken build never reaches production.

## Negative consequences

- A deploy has to wait for the CI run of the commit (a few minutes).
- Until step 2, the deploy script does not check that waiting itself.

## Risks

- **Deploy before the CI finished** – Arcane pulls the previous `main` image and the
  fingerprint check fails ("not confirmed"). – Documented in README and CLAUDE.md; step 2
  makes the script check it.
- **Package private after the first push** – Arcane cannot pull. – Set both packages to
  public once (GitHub → Packages → settings).

## Scope

VOJAĜO production images.

## Possible exceptions

None.
