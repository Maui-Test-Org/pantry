---
paths:
  - 'web/src/**'
---

# Pages in the web app

Kitchen managers use Pantry on a phone in the middle of a shift, so a page has to be readable at a glance.

- Every page sets the browser tab title to `<Page name> · Pantry` (for example `Shopping list · Pantry`), so a manager with several tabs open can find it. The stock list's title is `Stock · Pantry`.
- An empty page says what is missing and what to do next in one short sentence, never just "No items".
- A number staff act on (how much is left, how much to order) is the largest text in its row.
- Before opening a pull request that changes how a page looks, take screenshots at 375px and 1280px wide and look at them yourself. Fix anything cramped, misaligned or hard to read before asking anyone to review.
