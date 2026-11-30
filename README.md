# AIME – Dhandha Intelligence

**Before You Say YES, Ask AIME.**
India's voice-first Order-to-Cash Deal Risk Intelligence prototype for B2B micro/small manufacturers and wholesale distributors.

## Quick Start (One Command via Docker)

No API keys or `.env` file are required to run AIME.

```bash
docker compose up --build
```

Then open **http://localhost:3000** in your browser.

## Voice Assistant (new)

Tap the big mic and say the whole deal in one sentence, e.g. *"Enakku indha order profitable ah irukkuma? Raw material cost 40,000, labour cost 15,000, order value 80,000."* AIME shows live transcription, reads the numbers back for confirmation, asks for missing transport/electricity costs instead of guessing, then shows a result card (revenue, expenses, profit, margin, minimum safe price, risks) and speaks the verdict. Languages: English, Hindi, Tamil, Telugu, Hinglish. Say *"switch to Tamil"* to change language by voice.

## Core Capabilities Implemented

1. **Voice QuickStart (Tamil · Hindi · English):** Answer 3 questions (order value, cost, payment days) using browser Web Speech API (`en-IN`, `ta-IN`, `hi-IN`) with forgiving Indian currency parsing (`lakh`, `thousand`, `days`) and manual fallbacks.
2. **Deterministic DealCheck Engine:** Pure JavaScript computes gross margin, upfront working-capital lockup, financing carry cost, net margin, risk score, and explicit confidence levels (`Provisional` → `Moderate` → `High`).
3. **Conditional Indian Regulatory Intelligence:** Distinguishes Udyam-registered Micro/Small manufacturers from wholesale distributors (commercial credit-risk mode). Uses actual acceptance/order dates to check MSMED Act Section 15 (45-day written / 15-day unwritten caps), Section 16 compound interest (3x RBI Bank Rate), and Income-tax Act 2025 Section 37(2)(g) & Section 37(3) deduction timing (deductible in the tax year of actual payment when paid past the Section 15 limit into a later tax year, with no ITR filing-deadline exception).
4. **Live What-If Simulator & WhatsApp Negotiation Assistant:** Interactive Advance % and Credit Period sliders recalculate verdicts live and generate polite localized Tamil/Hindi/English WhatsApp counter-offers.
5. **Overdue Receivables & CSV Import:** Track wholesale overdue balances, credit holds, and Tally/Vyapar CSV uploads.

## Environment Variables

Optional placeholders are documented in `.env.example`. The prototype runs completely offline/locally without setting any secret keys.

## Notes

- **Voice input** uses the browser Web Speech API: works in Chrome/Edge on `localhost` or HTTPS only (not Firefox). Manual entry and demo presets always work.
- **Assumptions to review:** the RBI Bank Rate (`src/engine/msmeRules.js`) and the 18% working-capital financing rate (`src/engine/dealCheckEngine.js`) are hardcoded. Confirm current values, and have a CA verify the Income-tax Act 2025 section references.
- Run `npm install` once locally to generate `package-lock.json`, then commit it for reproducible builds.
