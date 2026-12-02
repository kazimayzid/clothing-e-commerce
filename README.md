This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Customer commerce configuration

Configure these server-side environment variables before enabling checkout and Google sign-in:

```dotenv
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
CHECKOUT_SHIPPING_AMOUNT=
CRON_SECRET=
```

Checkout requires the server-side `CHECKOUT_SHIPPING_AMOUNT` setting and has no shipping default. It must be a non-negative amount with up to two decimal places. This release does not calculate VAT or tax. Percentage and fixed coupons can still be validated when shipping is unconfigured, but the quote will not show a final total; free-shipping coupons require a configured shipping amount. Checkout remains unavailable until shipping is configured. Historical order tax snapshots are retained and are not recalculated.

For Google OAuth, register the Better Auth callback URL `https://<your-app-origin>/api/auth/callback/google` in Google Cloud Console (use your local origin for development). Keep the client ID and secret server-side. Existing accounts are not silently linked based on matching email; sign in with the verified account first, then use **Link Google account** under Account → Profile Settings. OAuth configuration is read when the server starts.

The expired stock-reservation endpoint is `POST /api/v1/cron/release-expired-stock`. Schedule it every few minutes and send `Authorization: Bearer $CRON_SECRET`. The value must be a long random server-only secret. This endpoint cancels expired unpaid reservations and returns stock in a transaction.

Guest order proof redemption, recovery, guest session creation, checkout, and order viewing use durable PostgreSQL rate-limit buckets. Apply `20261129130000_guest_order_rate_limits` before deploying those handlers. The existing cron endpoint also removes expired rate-limit buckets. The application reads `x-real-ip` as the client address; configure the trusted reverse proxy to overwrite this header and strip any client-provided value. Production requests without a valid proxy-provided address fail closed for guest checkout/order access.

Review and manually apply the new migrations in timestamp order after confirming their preconditions. This implementation does not apply migrations automatically.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
