# Vela AI

An AI sales assistant for online shops in Mongolia. A shop connects its catalogue, and the assistant answers shoppers in Mongolian on the shop's website, Messenger and Instagram.

I built it on my own in March 2026 to work through the hard parts of a multi-tenant AI product. It is a working prototype, not a business with customers.

[Live site](https://vela-ai-liard.vercel.app) · [Author](https://temuulen.tech)

![The Vela AI home page. The heading says, in Mongolian: Not a chatbot. A salesperson.](docs/home.jpg)

## How an answer is made

```mermaid
flowchart LR
  W[Website widget] -->|API key| L
  M[Messenger, Instagram] -->|signed webhook| L
  L[Rate and plan limits] --> C[Claude Sonnet]
  C <-->|up to 3 steps| T[Tools for one shop]
  T --> P[(PostgreSQL + pgvector)]
  C --> A[Answer, saved with its token count]
```

The model never writes a query or names a shop. The server creates the tools for one shop, and the model can only fill in their inputs:

| Tool                | What it does                                                                     |
| ------------------- | -------------------------------------------------------------------------------- |
| `searchProducts`    | Finds products by meaning, with filters for price, brand and category            |
| `getOrderStatus`    | Reads an order and its items                                                     |
| `getRecommendation` | Suggests products from cross-sell rules, or similar products when there are none |
| `initiateReturn`    | Records a return request for the shop to review                                  |

A shop's plan decides which of these the model gets at all.

## Decisions worth a look

- **Search:** products are embedded with Voyage AI and searched with pgvector, using an HNSW index. Shop, stock and price filters run in the same query. See [`product-search.ts`](server/lib/product-search.ts).
- **Cost:** short history, a cap on output, at most three steps, prompt caching, and a cheaper model for the public demo. See [`pipeline.ts`](features/chat/lib/pipeline.ts).
- **Webhooks:** the signature is checked before anything is read. Meta gets its reply at once, the answer is written afterwards, and a repeated message is skipped. See [`webhooks/meta`](app/api/webhooks/meta/route.ts).
- **Website import:** a shop names the site to read, so the crawler refuses to connect to a private address, also after a redirect. See [`safe-fetch.ts`](server/lib/crawler/safe-fetch.ts).
- **Channel tokens:** access tokens are encrypted with AES-256-GCM before they are stored. See [`crypto.ts`](server/lib/meta/crypto.ts).
- **Payments:** a QPay callback is never trusted by itself. The server checks its token and asks QPay whether the full amount was paid. Then it changes the plan, the subscription and the payment log in one transaction, and only once. See [`subscription.ts`](server/lib/subscription.ts).

## Known limits

- The tests cover payments, the website import's address check, the Meta webhook (signature check and message parsing) and channel token encryption only. There is no evaluation set for the answers yet.
- Rate limits live in memory, so each server instance counts on its own.
- The app connects as the database owner, so row-level security does not hold it back. Every query filters by shop itself.

## Run it

You need Node 22, pnpm, a [Neon](https://neon.tech) database, and keys for Anthropic and Voyage AI. QPay, Meta and email keys are only needed for those features.

```bash
pnpm install
cp .env.example .env     # fill in the database, AUTH_SECRET, Anthropic and Voyage keys
```

Run `CREATE EXTENSION vector;` once in the Neon SQL editor, then:

```bash
pnpm db:migrate
pnpm db:seed             # two sample shops
pnpm db:embed            # embeddings for their products
pnpm dev
```

The tests need only Docker. They start their own database and remove it:

```bash
pnpm test
```

## Built with

Next.js 16, React 19, TypeScript, tRPC, Vercel AI SDK, Claude, Voyage AI, Drizzle, PostgreSQL, Auth.js and Tailwind CSS.
