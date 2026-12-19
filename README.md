# AIME Dhandha: Voice-First Order-to-Cash Deal Intelligence

**Before you say YES, ask AIME.**

AIME Dhandha helps a small Indian manufacturer or distributor decide whether to accept a B2B order. The owner describes the order (by voice or by typing); AIME shows the real profit after waiting costs, the cash the deal will tie up, the buyer's payment risk, the relevant MSME payment rules, and safer terms to counter-offer.

> **Core principle: AI understands the business conversation. Deterministic code calculates the financial result. The owner receives an explainable decision.**

- Live demo: `<add deployed URL here>`
- Demo video: `<add video link here>`

> **All businesses, customers and rupee figures in the demo scenarios (Apex Industrial Corp, Sri Murugan Traders, Kaveri Precision Tech, etc.) are fictional and illustrative.** They exist only to show how the tool behaves.

## Screenshots

![3D hero](docs/hero-3d.png)

| DealCheck verdict | Statutory rules and what-if | Voice assistant |
| --- | --- | --- |
| `<add screenshot>` | `<add screenshot>` | `<add screenshot>` |

## What is implemented

- **DealCheck engine** (`src/engine/dealCheckEngine.js`): margin, advance, working-capital lock-up, financing cost, cash shortfall, buyer overdue exposure, a rule-based risk score, a verdict (accept / negotiate / reject), a recommended advance and credit period, and a minimum safe selling price.
- **Confidence and missing-data handling:** results are labelled Provisional, Moderate or High confidence. A clean-looking order that has no cash or buyer-history information is shown as **"Looks OK, Verify Missing Details"**, never as "Safe to Accept". Missing or invalid QuickStart inputs return "need info" with no recommendation.
- **MSME payment-rule awareness** (`src/engine/msmeRules.js`): MSMED Act Section 15 limits (45 days with a written agreement, 15 days without), Section 16 interest at three times the RBI Bank Rate with monthly rests, and buyer tax-deduction timing under Income-tax Act, 2025, Section 37(2)(g) and 37(3). Wholesale distributors get a commercial-risk mode instead.
- **Voice input** in English, Hindi, Tamil, Telugu and Hinglish through the browser Web Speech API, with an offline rule-based parser and a read-back confirmation step. Small voice calculators (money left, compare two orders, trip cost, stock check, workforce cost).
- **Live what-if sliders**, localized WhatsApp counter-offer text, overdue-receivables view with CSV import, and a local (browser-only) deal history.
- **3D hero** (`src/ui/`): a draggable CSS-3D cube above the tabs showing the 45-day, 15-day and Section 16 interest rules. Its numbers come from `regulatoryConfig.js`, so they always match what the engine uses; it respects `prefers-reduced-motion`, pauses off-screen, and is isolated from the calculation code (see `tests/heroFacts.test.js`).
- **Optional AI extraction** (`api/extract-deal.js`): a serverless function that turns a spoken sentence into numbers. The app works without it.

## Architecture

```mermaid
flowchart LR
    Owner([Business owner]) -- speaks or types --> UI[React UI<br/>src/App.jsx]
    UI -- transcript --> Parser{{Offline parser<br/>src/engine/voiceParser.js}}
    UI -. transcript, optional .-> API[/api/extract-deal<br/>serverless function/]
    API -- server-side API key --> LLM[(Claude API)]
    LLM -- numbers only, JSON schema --> API
    API -- validated numbers --> UI
    Parser -- numbers --> Confirm[Read-back and confirm]
    UI --> Confirm
    Confirm -- confirmed numbers --> Engine[Deterministic engine<br/>dealCheckEngine.js + msmeRules.js]
    Config[regulatoryConfig.js<br/>dated Bank Rate table] --> Engine
    Engine -- verdict, metrics, flags, assumptions --> UI
    UI --> Owner
```

### AI versus deterministic calculation

| Layer | Does | Never does |
| --- | --- | --- |
| AI (optional, server-side) | Reads a spoken or typed sentence in English, Hindi, Tamil or Telugu and returns candidate numbers (order value, costs, credit days, advance %). | Calculate profit, risk, interest, tax effects or any recommendation. It is told to return `null` rather than guess. |
| Validation | Clamps every AI field to a sane range and drops anything non-numeric. The owner confirms the numbers read back to them. | Trust AI output blindly. |
| Deterministic engine | All money, margin, cash, risk scoring, statutory limits, interest and verdicts, in plain JavaScript with automated tests. | Call a model or network. It runs offline and gives the same output for the same inputs. |

If the AI endpoint is unavailable or not configured, the offline parser is used and the deal maths is unchanged.

## Technology stack

React 18, Vite 6, Tailwind CSS 3, lucide-react. Serverless function on Vercel (Node, plain `fetch`, no SDK). Tests use Node's built-in test runner (`node:test`), so there is no extra test dependency. Docker image: `node:22-slim`.

## Run locally

Requires Node.js 20 or newer (22 recommended).

```bash
npm install     # installs dependencies (lockfile not yet committed)
npm run dev     # http://localhost:3000
```

`npm run dev` and Docker do not serve `/api`, so voice input uses the offline parser. To try AI extraction locally, run `vercel dev` with `ANTHROPIC_API_KEY` set in `.env`.

With Docker (no API key needed):

```bash
docker compose up --build   # http://localhost:3000
```

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | No | Enables AI extraction in `api/extract-deal.js`. **Server-side only: never prefix with `VITE_`.** Set it in Vercel under Settings, then Environment Variables. |
| `ANTHROPIC_MODEL` | No | Overrides the default model used by the extraction endpoint. |

Copy `.env.example` to `.env` for local use. `.env` is git-ignored; never commit a real key.

## Testing and deployment

```bash
npm test            # unit tests for the engine and the API guards
npm run build       # production build into dist/
```

The suite covers margin, advance, working-capital and financing maths; cash shortfall; buyer overdue exposure; risk scoring and verdicts; recommended advance and minimum safe price (including a property-style check that the price really delivers the target margin); missing and invalid inputs; the 15, 45 and 46-day boundaries; monthly-compound Section 16 interest against independently computed figures; order, invoice, delivery and acceptance dates (deemed acceptance, written objection, missing and contradictory dates); leap years; payment-date boundaries including future dates; tax-year transitions around 31 March / 1 April; the Bank Rate schedule; and the extraction endpoint's validation, origin check, rate limit, timeout and error handling (with the upstream API mocked).

GitHub Actions (`.github/workflows/ci.yml`) runs `npm ci`, `npm test` and `npm run build` on every push to `main` and every pull request. A committed `package-lock.json` is still recommended for fully reproducible installs. Until one is generated and committed, CI and Docker use `npm install` rather than `npm ci`.

Deployment: import the repository into Vercel (Vite preset) and add `ANTHROPIC_API_KEY` if you want AI extraction. The Docker image installs with `npm ci` for reproducible builds.

## Regulatory assumptions and how to update them

Rates and legal references live in `src/engine/regulatoryConfig.js`, not in the calculation code.

- **RBI Bank Rate: 6.25%** from 4 December 2026. Source: RBI press release 2026-2027/1638, *Monetary Policy Statement, 2026-27, Resolution of the MPC, December 2 to 4, 2026* ([rbi.org.in](https://rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=64116)). The release states the Bank Rate "stands adjusted" at 6.25% without a separate effective date, so the announcement date is used. Section 16 interest is therefore estimated at 3 x 6.25% = **18.75% p.a.** for dates on or after that day.
- The previous 5.75% value is kept for earlier dates only and is marked **unverified** in the code.
- The rate is a dated table, not a fixed constant. **To update it:** add one entry at the top of `BANK_RATE_SCHEDULE` (effective date, rate, RBI reference), then run `npm test`.
- **Income-tax Act, 2025, Section 37.** Sub-section (1): the sums in sub-section (2) are deductible only in the tax year they are actually paid. Clause **(2)(g)**: an amount payable to a micro or small enterprise beyond the time limit in Section 15 of the MSMED Act. Sub-section **(3)**: for sub-section (2) sums *other than clause (g)*, payment after the liability year but by the return due date under section 263(1) still counts for the liability year. **Verification status:** these provisions were checked against the Income Tax Department's published Section 37 page and against the Gazette corrigendum of 30 January 2026 (which contains no correction to Section 37), and the Finance Bill 2026's list of clauses shows no amendment to Section 37. The verbatim text of Section 37 in the Gazette copy of Act 30 of 2025 was **not** retrieved, so confirm the exact wording there before relying on it.
- **MSMED Act, 2006, Sections 15 and 16** are unchanged by the MSMED (Amendment) Act, 2026 (Act 16 of 2026), which inserted a new Section 15A for TReDS settlement by central public sector enterprises. Section 16 is modelled as: compound interest with monthly rests at three times the RBI Bank Rate, from the appointed day (or the day after the agreed date).
- **Financing rate (18% p.a.)** is an *illustrative* working-capital borrowing cost, not a lender quote. It is configurable: `runDealCheck(input, { financingRateAnnual: 0.12 })`, and the assumption is returned with every result.

### How tax-year timing is decided

The buyer's deduction year depends on the **actual payment date**, never on a proposed credit period.

- Paid within the Section 15 limit: clause (g) does not restrict the deduction.
- Paid beyond the limit but in the same tax year: no shift (interest still applies).
- Paid beyond the limit in a later tax year: the deduction moves to the year of payment.
- **No actual payment date entered:** AIME returns a *conditional estimate* with a disclaimer and shows no deduction year. In the UI, use the optional "Actual Payment Date" field once payment is made.

A deduction year is shown only when **all** of these hold: the acceptance date is confirmed, an actual payment date was entered, it is not before acceptance, and it is not after today's date (a future date is a plan, not a payment). Otherwise the result is conditional and no year is shown.

The tax year is taken as 1 April to 31 March. The acceptance date is also used as the date the liability arose.

### How the Section 15 clock is started

The order date, the invoice date and the legal acceptance date are three different things, and the engine never substitutes one for another.

- **Order date and invoice date** are informational. They never start the clock; they are only checked for consistency (for example, delivery or an invoice dated before the order is rejected as an invalid combination).
- **Acceptance date** (MSMED Act Section 2(b)) is derived from the **delivery date** and whether the buyer **objected in writing within 15 days of delivery**:
  - no written objection: the day of actual delivery is the day of deemed acceptance;
  - written objection: the day the supplier removed the objection (if it is not yet removed, acceptance has not happened and no due date is shown);
  - an acceptance date can also be supplied directly.
- **Due date** = acceptance date + 45 days with a written agreement, or + 15 days (the "appointed day" period) without one.
- **Missing or unconfirmed acceptance information is handled conservatively.** With no delivery or acceptance information there is no due date, no date-based lateness and no deduction year; only the day-count comparison (for example 60 days against the 45-day cap) still runs. With a delivery date but the objection question unanswered, the date is marked *provisional* and tax-year results stay conditional.

## Known limitations

- **Awareness tool, not advice.** Legal and tax outputs are estimates; confirm with a Chartered Accountant or lawyer.
- **Acceptance date:** derived from the delivery date, the written-objection answer and the objection-removal date as described above. Disputes about whether goods conform, partial deliveries and multiple deliveries under one order are not modelled; each calculation covers one delivery.
- **Written payment period:** when a written agreement exists, the deal's entered credit period is treated as the agreed payment period, capped at 45 days. The UI does not separately capture the agreement's exact payment clause, so the entered credit period must match the written contract.
- **Year-end reading of Section 37(2)(g):** lateness is tested at the actual payment date. When the Section 15 limit ended only after the accrual year closed, the Act's wording does not say whether it is tested at payment or at year-end; the result then carries a note to confirm the year with a Chartered Accountant.
- **Interest is approximate:** it is compound interest with monthly rests at 3x the Bank Rate, but one Bank Rate (as of the calculation date) is applied for the whole delay and rests are treated as 30-day months, with simple interest on the odd days. Real rests fall on calendar months.
- **Simplifying assumptions:** all production cost is paid up front, any advance arrives on day 0, GST and other taxes are ignored, and the buyer pays after the credit period plus their average delay. Cost inputs are the owner's own estimates.
- **Risk score and verdict thresholds are heuristic rules** designed for explainability, not a statistically calibrated credit model.
- **Rate limiting is per serverless instance.** `api/extract-deal.js` keeps an in-memory counter, so each warm instance has its own and counters reset on cold start; the effective limit is roughly the limit multiplied by the number of warm instances. The same-origin check only stops other websites calling it from a browser; it is not authentication. For hard protection, set a spend limit on your Anthropic account, or move rate limiting to shared storage (for example a Redis-backed limiter) if usage grows.
- **Privacy:** with AI enabled, the spoken transcript is sent to Anthropic's API. Saved deals stay in the browser's local storage.
- **Voice** relies on the browser Web Speech API (Chrome or Edge, on HTTPS or localhost). Tamil and other non-English recognition quality varies by browser and device. Non-English UI text needs native-speaker review, and detailed legal text is English only.
- **Not covered by automated tests:** the React UI and live voice recognition (checked manually), and the real Anthropic API (mocked in tests).

## Project layout

```
api/extract-deal.js         Serverless AI extraction endpoint
api/_lib/guards.js          Validation, origin check, rate limiter
src/engine/                 Deterministic engine, rules, voice parsers
src/engine/regulatoryConfig.js   Dated Bank Rate table and legal references
src/App.jsx, src/i18n/      UI and translations
tests/                      Automated tests (node:test)
```

## Licence

[MIT](LICENSE)
