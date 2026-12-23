# CreditWise

CreditWise is a full-stack personal credit health workspace designed for Indian users (INR `₹`). It helps you track multiple credit cards and loans, understand revolving credit card utilization separately from total debt, model debt repayment scenarios, follow a prioritized recovery timeline, and ask grounded questions to a server-side AI Credit Coach powered by Gemini.

> **Disclaimer:** CreditWise never fabricates CIBIL or bureau credit scores. All metrics, utilization percentages, and repayment projections are calculated deterministically from the financial figures you enter.

---

## Key Features

- **Authentication & Account Isolation:** Secure signup, login, logout, and password-reset endpoints using HTTP-only JWT cookies, `bcryptjs` password hashing, rate limiting, and per-user data isolation.
- **Multi-Account Credit Management:** Add, edit, and delete multiple accounts across `Credit Card`, `Personal Loan`, `Home Loan`, `Auto Loan`, and `Other` types.
  - Calculates individual card utilization and combined credit card utilization (`total card balances / total card limits × 100`).
  - Excludes loans from credit card utilization while tracking total outstanding debt across all accounts and available revolving credit.
  - Backward-compatible one-time migration path for legacy single-balance profiles without silently rounding stored values.
- **Whole-Rupee INR Inputs & Safe Validation:**
  - All monetary inputs (`creditLimit`, `outstandingBalance`, income, expenses, EMIs, savings, and simulator amounts) enforce whole rupees (`0–9` digits only, no decimals or browser spinners) on both frontend and backend.
  - Interest/APR fields remain decimal-capable (`0–100%`).
  - Legacy fractional values already stored in a database are preserved verbatim when read and flagged for manual editing rather than silently rounded.
- **Dashboard & Budget Indicators:** Compact KPI cards, revolving utilization breakdown, income/expense/EMI/savings ratios, and prioritized recommendations—with clean empty states when profile data is missing.
- **Debt Repayment Simulator:** Compares baseline repayment against extra monthly payments with interest savings and amortization charts.
- **Recovery Plan:** Actionable timeline tailored to your saved account utilization, payment history, and debt profile.
- **AI Credit Coach (Dark Theme):** Two-panel responsive chat workspace with persistent conversation history (create, rename, delete, switch), auto-titling, smart auto-scroll with jump-to-latest control, and deterministic backend math grounding passed to Gemini.

---

## Tech Stack

- **Frontend (`client/`):** React 19, Vite 8, React Router 7, Tailwind CSS 4, Recharts, Lucide Icons, Axios
- **Backend (`server/`):** Node.js, Express 5, Mongoose 9 (MongoDB Atlas), Zod 4, JWT (`jsonwebtoken`), `bcryptjs`, `dotenv`
- **AI Integration:** `@google/genai` (server-side only via `/api/coach/*`)
- **Testing:** Built-in Node test runner (`node --test`)

---

## Project Structure

```text
Creditwise/
├── client/                  # React + Vite frontend
│   ├── src/
│   │   ├── components/      # Dashboard, Profile form, Simulator, Plan, Coach UI
│   │   ├── utils/           # Currency formatting, input helpers, API helpers
│   │   ├── App.jsx
│   │   └── App.css
│   └── package.json
├── server/                  # Express API + persistence + Gemini client
│   ├── config/db.js         # MongoDB connection & storage mode selection
│   ├── models/              # Mongoose schemas (User, CreditProfile, Coach chats)
│   ├── routes/              # auth.js, profile.js, coach.js
│   ├── tests/               # coach.test.js, stages.test.js, accounts.test.js
│   ├── utils/               # Math, validation, memory store, Gemini client
│   └── index.js
├── .env.example             # Safe environment variable template (no secrets)
├── .gitignore
└── package.json             # Workspace scripts
```

---

## Environment Variables

Copy `.env.example` to `.env` (or `server/.env`) and set values as needed. Never commit real `.env` files or API keys.

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | No | Server port (defaults to `3000`). |
| `NODE_ENV` | No | `development` or `production`. |
| `MONGO_URI` | No | MongoDB connection string (recommended for persistent production data). |
| `REQUIRE_MONGO` | No | Set to `true` to refuse writes (returning `503`) when MongoDB is unavailable. |
| `PREVIEW_MEMORY_MODE` | No | Set to `true` to force temporary in-memory storage even when `MONGO_URI`/`REQUIRE_MONGO` are set. **Data resets on server restart.** |
| `JWT_SECRET` | Recommended | Secret used to sign auth cookies (generates an ephemeral secret on boot if omitted). |
| `GEMINI_API_KEY` | For AI Coach | Server-side Gemini API key (place in `server/.env` locally or hosting Secrets). |
| `GEMINI_MODEL` | No | Optional model override (defaults to `gemini-3.5-flash-lite`). |
| `CLIENT_ORIGIN` | No | Optional extra allowed CORS origin. |
| `VITE_API_BASE_URL` | No | Optional frontend API base URL override (leave blank for same-origin). |

### Storage Modes

1. **MongoDB mode (persistent):** Set `MONGO_URI` and `REQUIRE_MONGO=true` with `PREVIEW_MEMORY_MODE=false`.
2. **Temporary in-memory mode (demo/preview):** Set `PREVIEW_MEMORY_MODE=true` (or leave `MONGO_URI` unset and `REQUIRE_MONGO=false`). All features work, but users, profiles, and Coach conversations are **temporary and do not survive server restarts**.

---

## Local Development

```bash
# Install dependencies (root + workspaces)
npm install

# Build the React frontend into client/dist
npm run build

# Start the Express server (serves both API and built frontend)
npm start

# Lint the frontend
npm run lint
```

### Run Automated Tests

```bash
node --test server/tests/coach.test.js server/tests/stages.test.js server/tests/accounts.test.js
```

---

## API Overview

- **Health**
  - `GET /api/health` — Returns server status and active storage mode (`connected`, `in-memory`, or `unavailable`).
- **Auth (`/api/auth`)**
  - `POST /api/auth/register` · `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/me`
  - `POST /api/auth/request-password-reset` · `POST /api/auth/reset-password`
- **Profile & Accounts (`/api/profile`)**
  - `GET /api/profile` · `POST /api/profile`
  - `POST /api/profile/accounts` · `PUT /api/profile/accounts/:accountId` · `DELETE /api/profile/accounts/:accountId`
  - `POST /api/profile/simulate-debt`
- **AI Credit Coach (`/api/coach`)**
  - `POST /api/coach/message`
  - `GET /api/coach/conversations` · `POST /api/coach/conversations`
  - `GET /api/coach/conversations/:id` · `PATCH /api/coach/conversations/:id` · `DELETE /api/coach/conversations/:id`
  - `POST /api/coach/conversations/:id/messages`