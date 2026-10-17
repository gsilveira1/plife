# Exploratory tests

An exploratory session is a person who examines the app with a goal, without a script. Section 11.1 of the architecture asks for one session before each release. The automated support (preview per PR, API fuzzing, Playwright traces) lives next to the sessions.

## How a session works

1. Pick a charter from `charters/` or write a new one with the template below.
2. Set a time box of 60 to 90 minutes. Do not extend it.
3. Use a real device when the charter asks for it (an Android phone, an iPhone). Use the preview app of the PR or staging. Do not use production.
4. Write notes as you go: what you did, what you saw, what surprised you. Take screenshots and screen recordings.
5. Record each problem at the moment you find it, with the steps and the device.
6. At the end, write the report in `reports/<yyyy-mm-dd>-<charter-id>-<your-name>.md` with the template below.
7. Open one issue for each bug. Each bug that is confirmed becomes an automated test in the layer that fits (unit, integration, BDD, or E2E). Link the issue in the report.

## Charter template

```
# Charter <id>: <title>

Explore <the area or the flow>
with <resources, devices, data, conditions>
to discover <the risk or the question>.

## Preparation
- Device, browser, network condition, account, data.

## Ideas to try
- Short list of starting points. The tester can leave this list.

## Out of scope
- What this session does not examine.
```

## Report template

```
# Session report: <charter id> on <date>

- Tester:
- Build (commit or preview URL):
- Device, OS, browser, network:
- Duration:

## What was done
Short list, in order.

## Findings
| # | Severity (blocker, major, minor, idea) | Description | Steps | Evidence | Issue |

## Questions and ideas for the product

## Automated tests to add
```

## Automated support

- `fuzz/schemathesis.sh`: property-based fuzzing of the API from the OpenAPI document. The nightly workflow runs it against staging. See `fuzz/README.md`.
- Playwright traces: `tests/e2e` keeps a trace, a screenshot and a video of each failed test (`test-results/`).
