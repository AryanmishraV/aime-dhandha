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

After a verdict, AIME asks whether to change a cost (say e.g. *"labour 20,000"*), get the safe price message, or check another order. A spoken welcome plays from the **Hear welcome** button.

If only transport or electricity is given, AIME asks for the total cost. If the order amount, cost or payment days are missing, AIME asks for them and never reuses figures from the screen. Screens use plain wording in all five languages (translations need native-speaker review; detailed legal text is English only).

**Voice calculators** (ask by voice or tap a button; AIME asks for each figure and also accepts typed numbers): money left, comparison of two orders, trip cost (distance × rate + tolls), stock check (stock against daily use), and workforce cost (workers × daily wage × days). They use only the figures you give and run offline.

## Core Capabilities Implemented

1. **Voice QuickStart (Tamil · Hindi · English):** Answer 3 questions (order value, cost, payment days) using browser Web Speech API (`en-IN`, `ta-IN`, `hi-IN`) with forgiving Indian currency parsing (`lakh`, `thousand`, `days`) and manual fallbacks.
2. **Deterministic DealCheck Engine:** Pure JavaScript computes gross margin, upfront working-capital lockup, financing carry cost, net margin, risk score, and explicit confidence levels (`Provisional` → `Moderate` → `High`).
3. **Conditional Indian Regulatory Intelligence:** Distinguishes Udyam-registered Micro/Small manufacturers from wholesale distributors (commercial credit-risk mode). Uses actual acceptance/order dates to check MSMED Act Section 15 (45-day written / 15-day unwritten caps), Section 16 compound interest (3x RBI Bank Rate), and Income-tax Act 2025 Section 37(2)(g) & Section 37(3) deduction timing (deductible in the tax year of actual payment when paid past the Section 15 limit into a later tax year, with no ITR filing-deadline exception).
4. **Live What-If Simulator & WhatsApp Negotiation Assistant:** Interactive Advance % and Credit Period sliders recalculate verdicts live and generate polite localized Tamil/Hindi/English WhatsApp counter-offers.
5. **Overdue Receivables & CSV Import:** Track wholesale overdue balances, credit holds, and Tally/Vyapar CSV uploads.

## Environment Variables

No key is required: without one, voice input uses the offline rule-based parser. Deal math always runs locally. Variables are documented in `.env.example`.

## AI Voice Understanding (Vercel)

1. Import this repo into Vercel (framework preset: Vite).
2. In **Settings → Environment Variables**, add `ANTHROPIC_API_KEY`. Do not use a `VITE_` prefix.
3. Deploy (redeploy after changing variables), then speak a deal. The status line shows `AI understanding` or `offline parser`.

To test locally, run `vercel dev` with the key in `.env`. `npm run dev` and Docker do not serve `/api`, so they use the offline parser.

With AI enabled, the spoken transcript is sent to Anthropic's API. Follow-up answers are still parsed locally. The endpoint has only a basic per-instance rate limit and origin check, so set a spend limit on your API account.

## Notes

- **Voice input** uses the browser Web Speech API: works in Chrome/Edge on `localhost` or HTTPS only (not Firefox). Manual entry and demo presets always work.
- **Assumptions to review:** the RBI Bank Rate (`src/engine/msmeRules.js`) and the 18% working-capital financing rate (`src/engine/dealCheckEngine.js`) are hardcoded. Confirm current values, and have a CA verify the Income-tax Act 2025 section references.
- Run `npm install` once locally to generate `package-lock.json`, then commit it for reproducible builds.
