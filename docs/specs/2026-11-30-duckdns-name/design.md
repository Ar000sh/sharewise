# Production name sharewisefavs.duckdns.org (design, small change)

Date: 2026-11-30. Branch `feature/duckdns-name`. Builds on `docs/specs/2026-11-29-production-deploy/design.md`.

## Why
Production answers at `https://56-228-147-69.sslip.io`, a name made from the IP. For the demos the user wants a name
people can read and type. The user registered `sharewisefavs.duckdns.org` (DuckDNS, free) and set it to the Elastic
IP `56.228.147.69` (checked 30.11 with `nslookup`).

## Approaches
| | Approach | Trade-off | Verdict |
|---|---|---|---|
| **A** | **DuckDNS subdomain** | free, ready now; depends on DuckDNS like sslip.io did | **chosen by the user, 30.11** |
| B | Own domain (~€10/year) | the most "real" name; costs money and a registrar account | later, if wanted: same change with another name |
| C | Keep sslip.io | nothing to do; unreadable | rejected |

## Design
- **One name, set in one place per system:** Terraform variable `public_host` (default `sharewisefavs.duckdns.org`)
  replaces the name computed from the IP; GitHub variable `PUBLIC_HOST` (the deploy job's health check); the realm
  file (fresh setups). The sslip.io name is dropped everywhere: Keycloak knows one hostname (`KC_HOSTNAME`), so two
  names cannot both work.
- **The app VM is rebuilt on merge:** `public_host` is in its cloud-init, and `user_data_replace_on_change` replaces
  it (a few minutes down; harmless by design, P2). The Elastic IP moves to the new VM; Caddy fetches a certificate for
  the new name on its own.
- **Keycloak in production is changed by hand once** (F8: the realm is imported only on the first start): before the
  merge, `kcadm.sh` adds `https://sharewisefavs.duckdns.org/*` to the client `sharewise-web` (redirect URIs, web
  origins, post-logout URIs). Users and data stay.
- **Order:** kcadm change → merge → `infra` replaces the app VM → `deploy` → set `PUBLIC_HOST` before the merge so the
  health check polls the new name.
- The DuckDNS entry is kept by hand at duckdns.org; the Elastic IP never changes (P12), so no updater client runs
  anywhere.

## Failure modes
| # | Case | Mark |
|---|---|---|
| N1 | DuckDNS is down or the entry is changed by mistake (e.g. a DuckDNS updater on a laptop overwrites it with a home IP) | accepted: demo only; `nslookup` shows it; RUNNING.md says to set the IP by hand |
| N2 | The rebuilt app VM's first certificate request fails (DNS not yet pointing, rate limit) | accepted: Caddy retries; F10 |
| N3 | Old sessions: cookies were set for the sslip.io name | accepted: users sign in again once |

## Decisions
| # | Decision | Who |
|---|---|---|
| N-P1 | DuckDNS name `sharewisefavs.duckdns.org` | user, 30.11 |
| N-P2 | sslip.io dropped, not kept as a second name | call (Keycloak has one hostname) |
| N-P3 | The production realm is changed with kcadm, not by dropping the `keycloak` database | call (keeps the users) |
