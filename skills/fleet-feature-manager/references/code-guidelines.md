# Code guidelines for fleet work

Simple, clean, secure code. Read this when designing a feature and again when reviewing your own diff.

**Order of authority:** the user's instructions, then the repo's own guidance (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, lint rules, the docs those point to), then this file. If the repo says otherwise, the repo wins.

## Design: the smallest model that works

- **Solve the stated problem.** Build what the done criteria ask for, not what might be asked later (YAGNI). No flags, options or extension points without a current caller.
- **Fit the codebase.** Find how the repo already does this kind of thing (a similar feature, service, component) and follow it. Reuse existing helpers before writing new ones; search before you add.
- **Deep modules, small interfaces.** A module should hide a lot behind a little: few public functions, clear inputs and outputs. Don't split code into layers or files that only pass calls through.
- **Dependencies point inward.** Core logic doesn't know about transport, UI, storage or vendors; those adapt to it at the edges. Put complexity at the boundary, keep the core pure and testable.
- **One source of truth.** Each fact (a type, a constant, a rule) is defined once. Derive the rest.
- **Make wrong states unrepresentable** where the language allows it: precise types, required fields, closed unions instead of loose strings and booleans.
- **Explicit over clever.** Plain control flow, descriptive names, no hidden side effects. A reader should predict what a function does from its name and signature.
- **Small, reversible changes.** Prefer a design you can land in one reviewable PR. If it needs a migration or a breaking interface change, say so in the design note and get PM approval.

## Writing it

- Functions do one thing; keep them short enough to read without scrolling.
- Handle errors where you can act on them; otherwise let them propagate with context. Never swallow an error silently.
- Validate input at trust boundaries (network, user input, files, env, other processes), not repeatedly inside the core.
- No dead code, commented-out code, debug logging, or TODOs without an owner and an item.
- Comments explain _why_ (a constraint, a quirk, an invariant), never _what_ the code already says.
- Keep performance in mind on hot paths: no work in loops that can be hoisted, no unbounded lists, no N+1 calls.

## Security checklist (OWASP Top 10:2025)

Go through each that applies to the diff. Reference: <https://top10.owasp.org/2025/> and the OWASP Secure Coding Practices checklist.

| #   | Risk                                  | Ask of your change                                                                                                                              |
| --- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| A01 | Broken access control                 | Is every new endpoint, command or data read checked against who is asking? Default deny? No IDs a caller can swap to reach someone else's data? |
| A02 | Security misconfiguration             | Safe defaults? No debug modes, open CORS, verbose errors or sample credentials shipped?                                                         |
| A03 | Software supply chain failures        | New dependency really needed? Maintained, pinned, from the official registry, lockfile updated?                                                 |
| A04 | Cryptographic failures                | Secrets and sensitive data encrypted in transit and at rest with standard libraries? No home-made crypto, no weak hashes for passwords?         |
| A05 | Injection                             | All SQL, shell, HTML, paths and template input parameterised or escaped? No string-built commands from user data?                               |
| A06 | Insecure design                       | Did the design consider abuse cases, rate limits and trust boundaries, not only the happy path?                                                 |
| A07 | Authentication failures               | Sessions, tokens and credentials handled by the existing auth system? Expiry, rotation, no tokens in URLs or logs?                              |
| A08 | Software or data integrity failures   | Untrusted data never deserialised into code or privileged objects? Updates and artifacts verified?                                              |
| A09 | Logging and alerting failures         | Security-relevant events logged; secrets and personal data never logged?                                                                        |
| A10 | Mishandling of exceptional conditions | Failures fail closed? Timeouts, partial failures and retries handled without leaving inconsistent state?                                        |

Also: no secrets in code, tests, fixtures, commits or PR text.

## Tests

- Test behavior through public interfaces, not implementation details. A refactor that keeps behavior shouldn't break tests.
- Cover the done criteria, the edge cases from the design note, and at least one failure path.
- For a bug fix, the reproduction becomes the regression test, and it must fail before the fix.
- Keep only tests that earn their place (the repo's testing guide decides the bar). Deterministic: no sleeps, no network, no order dependence.

## QA plan

A QA plan is how a person would check the feature works, beyond the automated tests. Write it before you finish coding, so it tests the intent rather than what you happened to build.

```
## QA plan: <feature>
Setup: <environment, data, accounts, flags; never production or real user data>
1. <user action> → expect <visible result>
2. <edge case or error path> → expect <result>
3. <regression check: nearby existing behavior still works> → expect <result>
Surfaces: <every client/entry point this touches, and how each is checked>
```

Record the result of each step (pass/fail, evidence such as output or a screenshot path) when you run it.
