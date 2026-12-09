# 003. Python only for offline evaluation
- **Status:** Accepted 2026-12-09
- **Spec:** §3, §4 ("Why Python only for evaluation"), §6.4.3

## Context
Accuracy is the pilot's top risk, and measuring it means batch work: replaying thousands of utterances, comparing
models and prompt versions, and slicing accuracy by language and source. The request path is different: a single
HTTPS call with a JSON schema, and the phone must keep working offline with the rule parser anyway.

## Decision
- Python is allowed **only in `eval/`**, run by hand or in CI. `server.js` never starts or calls it.
- The request path stays JavaScript on the Node standard library.
- The eval drives the rule parser through a small Node CLI, so it measures the same code the phone runs.

## Consequences
- pandas, pydantic and notebooks are available where they pay off, with no second runtime to deploy or keep warm.
- Two languages in the repository; the boundary is the `eval/` folder.

## Alternatives considered
- **Node scripts for analysis:** possible, but slicing and reporting are much slower to build.
- **A Python service in the request path:** rejected in ADR 001.
