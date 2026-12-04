# NFT TRIP

MVP of the NFT TRIP Telegram bot and Mini App.

## Included in this stage

- `/start` checks that the user is subscribed to the configured channel.
- The Mini App authenticates users with signed Telegram `initData`.
- Users connect a TON wallet through TON Connect; private keys stay in the wallet.
- The wallet signs a TON Connect `ton_proof`; the server verifies it before linking. One wallet per Telegram account, and the first linked wallet cannot be replaced.
- Wallet linking re-checks channel membership when `BOT_TOKEN` is set. Wallets must be on `TON_NETWORK` (default `mainnet`).

Payments, NFT minting, sales and prize distribution are not part of this stage.

## Setup

1. Install Node.js 22.
2. Copy `.env.example` to `.env` and fill in:
   - `BOT_TOKEN` — token of the NFT TRIP bot from @BotFather;
   - `CHANNEL_ID` and `CHANNEL_URL` — the required channel;
   - `APP_BASE_URL` — public HTTPS URL of this app.
3. Add the bot as an administrator of the channel so it can check subscriptions.
4. Run:

```bash
npm install
npm run build
npm start
```

For local UI work without Telegram, set `ALLOW_DEMO_AUTH=true`. Never enable it in production.

## Checks

```bash
npm run lint
npm run typecheck
npm test
npm run build
```
