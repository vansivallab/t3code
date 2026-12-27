# <project>: implementation plan

status: <draft | approved YYYY-MM-DD>
tracker: <beads|github> root=<root item>

## Request

<what the user asked for, in their words where possible, and why it matters>

## What exists today

<relevant code areas, current behavior, constraints and prior work, with file paths>

## Options

### A. <name> (recommended)

<approach in a few sentences; what changes where>

- Pros: <…>
- Cons / risks: <…>
- Size: <features, rough effort>

### B. <name>

<…>

## Recommendation

<which option and why; what we are deliberately not doing>

## Design

<the chosen approach: components and their responsibilities, data flow, shared interfaces and contracts between features, migrations, security and performance considerations>

## Features

| done | id     | feature | depends on | parallel-safe with | done when | PR  |
| ---- | ------ | ------- | ---------- | ------------------ | --------- | --- |
| [ ]  | <item> | <…>     | <…>        | <…>                | <…>       |     |

Mark `[x]` and add the PR when a feature merges; strike through dropped ones and say why in the change log.

## Built differently / learned

<per feature, anything that was built differently from this plan, or discovered while building, that later features or future readers need to know>

## Open questions

<anything still undecided, and who decides>

## Change log

- <date>: <what changed and why>
