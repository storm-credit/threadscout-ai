# Slice K Plan — Zero-Cost Static `/showcase` Bundle Exporter & `minimum-action-agent-os` `0.2.3` Sync

## 1. Context & Baseline Authority

- **Baseline `main` SHA:** `67ebc09` (post-merge of PR #34).
- **Design Authorities:**
  - `docs/spec/PLATFORM_DECISION.md` (closed 9-field `PublicShowcaseCard` contract, Open Graph social preview, offset-`0` statutory disclosure, and `7d`/`12h` rolling TTL withdrawal)
  - `docs/spec/SECURITY_ARCHITECTURE.md` (strict separation between private Operator Studio and read-only public `/showcase` surface, zero-secret verification, and `Referrer-Policy` rules)
  - `docs/DEPLOYMENT_GUIDE.md` (zero-cost deployment topologies)
  - `CLAUDE.md` §§2, 5, 7, 11, 16, 18, 20, 21 (`minimum-action-agent-os` `0.2.3`)
- **Mapped Requirements, Harness Features, Blind Spots & Acceptance Criteria:**
  - `PR-10`, `PR-16`, `PR-19`, `NFR-04`, `NFR-08`, `NFR-10`, `NFR-13`
  - `F25`, `F26`
  - `BS-37`, `BS-60`, `BS-61`
  - `AT-14`, `AT-17`, `AT-20`, `AT-39`, `AT-45`, `AT-46`

## 2. Primary Specifications & Rejected Alternatives (`CLAUDE.md` §16)

1. **Primary References & Standards:**
   - *PKWARE APPNOTE.TXT (`6.3.x` ZIP File Format Specification) & RFC 1951 (`DEFLATE`):* Encode deterministic UTF-8 (`0x0800`) `.zip` archives using Node built-in `node:zlib.deflateRawSync` + IEEE 802.3 CRC-32 without external npm packages, rejecting `..`, absolute paths, backslashes, and duplicate entry names fail-closed.
   - *Cloudflare Pages / Netlify `_headers` & HTML `<meta name="referrer" content="no-referrer">` (`W3C Referrer Policy`):* Emit `_headers` for hosts that enforce edge headers and `<meta name="referrer" content="no-referrer" />` inside static HTML so hosts without custom response headers (e.g., GitHub Pages) still withhold document/subresource referrers while `.dest-btn` preserves anchor-scoped `referrerpolicy="origin"` on non-loopback `https:` origins.
   - *`minimum-action-agent-os` `0.2.3` (`os-state` & `rules/execution-architecture.md` §4.5):* Bound deduplicated always-on root instructions within `<= 200` lines, `<= 16,384` UTF-8 bytes (`16 KiB` default / `25 KiB` ceiling), and `<= 900` UTF-8 bytes per full top-level item (excluding verbatim-hashed canonical extracts); bound active `IMPLEMENTATION_STATUS.md` within `<= 450` lines and `<= 35,840` UTF-8 bytes (`35 KiB`); keep derived exports (`dist-showcase/`, `graphify-out/`) outside authoritative roots and blocked from Git tracking.
2. **Rejected Alternatives:**
   - *Adding a 10th `expiresAt` key directly onto `PublicShowcaseCard`:* Rejected because `PLATFORM_DECISION.md` and `AT-46` enforce a closed 9-field `PublicShowcaseCard` allowlist; `expiresAt` is carried on the outer static manifest wrapper (`entries[].expiresAt`) while `entries[].card` preserves the exact 9-field contract.
   - *Adding a third-party ZIP package (`jszip`, `archiver`):* Rejected per zero-dependency constraint; pure `Buffer` + `node:zlib` PKZIP encoding/decoding is deterministic and self-verifiable.
   - *Allowing non-loopback `http://` public origins in static OG metadata:* Rejected fail-closed (`422 invalid_public_origin`) so production social cards never emit cleartext `http://` links.

## 3. Module Classification (`CLAUDE.md` §20)

| File / Module | Classification | Responsibility |
| :--- | :--- | :--- |
| `packages/core/src/static-showcase-exporter.mjs` | **MISSING -> ADD** | Fail-closed `normalizeStaticShowcaseBaseUrl`, closed 9-field static `/showcase` HTML/OG/PNG/SVG/JSON bundle generator, secret check hook, and deterministic PKZIP encoder/decoder. |
| `scripts/export-static-showcase.mjs` & `package.json` | **MISSING -> ADD / MODIFY** | CLI static directory/ZIP exporter (`npm run export:showcase`) with output path-confinement guard blocking overwrites of repository source/canon folders. |
| `apps/web/showcase.js` | **MODIFY** | Support `<meta name="threadscout-static-base">` static mode: fetch `api/showcase-static.json`, withdraw expired (`Date.now() >= Date.parse(expiresAt)`) or malformed entries fail-closed in the browser, and run `#NNN` + NFD Hangul search offline. |
| `apps/web/{server.mjs,index.html,app.js}` | **MODIFY** | Expose authenticated operator-only `GET|HEAD /api/showcase-export.zip` (`404` on `public_showcase`, `503` on kill-switch) and 1-click `.zip` export UI inside `#backup-dialog`. |
| `CLAUDE.md`, `scripts/check-governance-and-floor.mjs`, `.gitignore`, `docs/{DEPLOYMENT_GUIDE.md,AGENT_OS_ADOPTION.md,IMPLEMENTATION_STATUS.md}`, `docs/spec/{PLATFORM_DECISION.md,SECURITY_ARCHITECTURE.md}` | **MODIFY** | Enforce `MAOS 0.2.3` (`<= 16 KiB` default, `<= 900B`/item, active state `<= 450L / 35 KiB`, derived-folder tracking block) and document static `/showcase` boundary labels. |
| `tests/static-showcase-and-maos-023.test.mjs` | **MISSING -> ADD** | Calibrated unit & E2E tests for PKZIP roundtrip, subpath/origin normalization, `AT-14` suppression + TTL withdrawal, static browser runtime TTL auto-hide, auth/CSRF/kill-switch gates, and `MAOS 0.2.3` checker failures on known-bad inputs. |

## 4. Success, Non-Goals & Stop Conditions

- **Explicit Boundary Note (`declared, not enforced` where applicable):** `_headers` HTTP security headers are enforced on Cloudflare Pages/Netlify and `declared, not enforced` on GitHub Pages (mitigated by `<meta name="referrer" content="no-referrer" />`); between static re-exports, expired cards are withdrawn in JS-enabled browsers via `entries[].expiresAt`, while non-JS social crawlers reading static HTML before re-export are `declared, not enforced` (dynamic Node `public_showcase`/`combined` servers enforce crawler withdrawal on every request).
- **Completion Proof:** `npm run verify && npm run orchestra:demo` exit `0`, real browser `360×740` & `1440×900` verification of Studio `.zip` export + static `/showcase` rendering passes, independent `maos-critic` reaches `0` blockers, and PR #35 + `main` CI pass.
