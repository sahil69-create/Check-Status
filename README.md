# GG Mouse Pro Premium Validator

This project adds a Node.js backend to the [Check-Status](https://github.com/sahil69-create/Check-Status) redesign. The existing GG Mouse Pro service provides the account and purchase records. The project does not store its own copy of customer records.

## Run locally

1. Extract the whole ZIP. Use Node.js 22 or newer.
2. On Windows, double-click **Start-Validator.cmd**. On any platform, open a terminal in this folder and run `npm start` or `node server.cjs`. No dependency installation or build step is required.
3. Open [the local validator](http://127.0.0.1:8787/). Keep the terminal open while using it. Press Ctrl+C in the server terminal to stop it.

For a different port, set `PORT` before starting the server. It listens only on the local computer. Internet access is required for lookups. Opening an HTML file directly provides a visual preview. Launch the server to check an email or an order.

## How the lookup works

The browser submits JSON to `POST /api/lookup`. The same handler runs in `server.cjs` locally and in `api/lookup.js` on Vercel. The browser request URL contains no account or order information.

| Mode | Example body | Success response fields |
| --- | --- | --- |
| Email | `{"mode":"email","value":"player@example.invalid"}` | `premium` as a boolean |
| Google Play order | `{"mode":"order","value":"GPA.0000-0000-0000-00000"}` | `userEmail`, `daysContain`, `purchaseDate`, `userSubscriptionExpireTime` |

The handler validates input, encodes identifiers, strips unrelated provider fields and returns no-store responses. It times out after eight seconds. The browser also cancels pending work after ten seconds or when switching tabs. An invalid provider response produces a service error. The UI shows an inactive subscription only after an explicit negative response.

The handler limits requests to 30 per minute per client IP per running instance. This counter resets with the instance. The legacy GET routes are separate. Add gateway-level limits across all routes for a public deployment. As in the existing service, possession of a valid order number can reveal a linked email. Review who should have access before publishing.

## Hosting and data handling

Use this project folder as the Vercel root with the Other preset and no build command. Keep the `api` folder and `vercel.json` alongside `index.html`. Uploading only the HTML or serving the folder with a static file server will leave the backend unavailable.

By default the handler calls the existing HTTPS validator at `https://check.ggmousepro.in`. It uses the two GET routes `/api/v3/users/is_premium/{email}` and `/api/v3/orders/{orderId}`. When this project hosts that domain, the two explicit Vercel rewrites continue to resolve those routes to the original provider. They do not route back into `/api/lookup`.

**Before handling real customer data**, confirm an HTTPS origin with the provider. The original Vercel configuration forwards the last hop to `http://api.gmp.jyyxt.online` over plain HTTP. Direct HTTPS to that provider failed during testing. The legacy upstream GET URLs contain the lookup value and may be logged by the proxy or provider. The application does not print or save the submitted values.

To switch to the provider's verified HTTPS endpoint, set the server environment variable `GMP_API_ORIGIN` to its HTTPS origin without a path. The two routes above must exist at that origin. Update the two legacy rewrite destinations to HTTPS as well, or retire them after all clients have migrated. Never put secrets in client code.

## Tests and interface

Run `npm test` to exercise the local server and the Vercel-style handler against simulated provider responses. The test suite does not query customers.

The interface retains the particle title assembly, interactive background, liquid inverse cursor, motion controls, optional email copy and responsive layout. The original repository snapshot is based on commit `d84a55ea95fc7d7c43fbcbe922d26a50e6c85f19`. Font and icon licenses are in `assets`.
