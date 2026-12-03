# Backend
Firebase is the backend platform.
Use Firebase Authentication, Firestore, Storage and Cloud Functions.
Trusted business rules must not exist only in browser JavaScript.

## Folder layout

All Firebase code (Auth, Firestore reads/writes, transactions, listeners) lives here.
The scripts in `frontend/assets/js/` only handle the page: reading inputs, rendering HTML,
clicks and messages. They call the functions below and never import Firebase directly.

```
backend/
  config/         firebase-config.js, firebase.js     Firebase project + app/auth/db objects
  auth/           auth-service.js (sign in/up, phone login index, verification email)
                  session-service.js (who is signed in, verified-email gate)
                  auth-guard.js
  users/          profile-service.js                  users/{uid}
  products/       product-service.js                  users/{uid}/products
  customers/      customer-service.js                 users/{uid}/customers
  orders/         order-service.js                    create / status / cancel (transactions)
                  order-request-service.js            Smart Order Link requests + approve / reject
  public-store/   public-store-service.js             publicStores/{uid} (public catalog, link on/off)
  subscription/   subscription-service.js             prices, payment requests, history
                  plan-status-service.js              expired Pro -> Free
  notifications/  notification-service.js
  dashboard/      dashboard-service.js
  analytics/      analytics-service.js
  admin/          admin-auth-service.js, dashboard-service.js, seller-service.js,
                  payment-service.js, subscription-service.js, pricing-service.js,
                  audit-log-service.js, earnings-data.js
  shared/         firestore-helpers.js, date-helpers.js
  firebase/       firestore/firestore.rules           (never published)
  functions/      Cloud Functions                     (never published)
```

## How it is served

Firebase Hosting serves one folder, and the browser runs the scripts in `backend/`,
so `scripts/build-hosting.mjs` assembles `dist/`:

- `frontend/`          -> `/`          (pages, CSS, UI scripts)
- `backend/**/*.js`    -> `/backend/`  (never `firebase/` rules or `functions/`)

`firebase.json` serves `dist` and runs the build automatically before every `firebase deploy`
(`hosting.predeploy`). For local preview without building, run `node scripts/dev-server.mjs`
(same layout, default http://localhost:5000/pages/auth/login.html).
If you use `firebase emulators:start`, run `node scripts/build-hosting.mjs` first.

Frontend scripts import backend modules with a relative path such as
`../../../backend/products/product-service.js`; this resolves to `/backend/...` on the site.
