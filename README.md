# Truly - RAG News Fact Checker

Minimal starter monorepo for a web app that performs news fact-checking with RAG.

## Services

- `apps/web`: Frontend (React + Vite)
- `apps/api`: Backend API (Express + MongoDB + Groq)

## Quick Start

1. Copy `.env.example` to `.env` and fill secrets.
2. Install dependencies:
   - `npm install`
3. Run both apps:
   - `npm run dev`

## Important Security Note

If an API key is ever shared in chat, rotate/revoke it immediately and replace it in `.env`.
