# Backend structure (NestJS, MVC by feature)

The API is a modular monolith: one NestJS app, split by business area (feature module). Inside every
feature the code is layered the MVC way, so a file's folder tells you what it does.

| Layer | Folder | What goes there | MVC role |
| --- | --- | --- | --- |
| Controller | `controllers/` | HTTP routes only: read the request, check permission, call a service, return its result | C |
| Service | `services/` | Business logic and database work (Prisma). Never reads `req`/`res` | M |
| DTO | `dto/` | Request bodies and query strings with class-validator rules | M (input) |
| Presenter | `presenters/` | Turns database rows into the JSON the apps receive | V |
| Helpers | `helpers/` | Pure functions and rules with no database access (easy to unit test) | - |
| Listeners | `listeners/` | Reactions to events (EventEmitter) | - |
| Module | `<name>.module.ts` | Nest wiring: which controllers and providers belong together | - |
| Data model | `prisma/schema/*.prisma` | Tables, one schema file per area; migrations in `prisma/schema/migrations` | M (data) |

Controller names say who calls them: `admin-*.controller.ts` = Super Admin / staff panels (`/api/v1/admin/...`),
`seller-*` or seller routes inside a controller = seller panel, the rest = storefront or public.

## Folder layout

```
backend/
├── api/index.ts              Vercel entry (wraps the same app)
├── prisma/
│   ├── schema/               *.prisma per area + migrations/
│   ├── seeds/                demo and dev data (npm run db:seed, logistics:demo, admin:seed ...)
│   └── scripts/              one-off tools (admin:grant, location:pincodes, tax:backfill:dev ...)
├── src/
│   ├── main.ts               starts the server
│   ├── app.module.ts         root module: imports every feature module
│   ├── app.setup.ts          prefix /api/v1, CORS, validation pipe, helmet
│   ├── config/               environment variables (env.ts, validated at start)
│   ├── common/               shared HTTP layer used by every feature
│   │   ├── guards/           jwt-auth, optional-jwt-auth, roles, admin
│   │   ├── decorators/       @CurrentUser, @Roles, @AdminController, @Can ...
│   │   ├── auth/             AuthUser type, auth common module
│   │   ├── admin/            permissions matrix, audit log, IP allowlist, platform roles
│   │   └── dto/              shared DTOs (admin list query, reason, date range)
│   ├── infrastructure/       talks to the outside world
│   │   ├── database/         PrismaService, PrismaModule
│   │   ├── notifications/    notification queue, OTP sender
│   │   ├── security/         encryption, TOTP (2FA)
│   │   ├── storage/          file storage
│   │   └── pdf/              PDF documents (invoices)
│   ├── modules/              business features, MVC inside each
│   │   ├── admin/            admin.module.ts: the admin panel (registers every admin-* controller)
│   │   ├── auth/             customer and staff sign-in, OTP, sessions
│   │   ├── users/            account, addresses, wallet, settings, price alerts; admin customers
│   │   ├── catalog/          products, categories, search, home, reviews, marketing/coupons, authenticity
│   │   ├── orders/           cart, checkout, payments, orders, invoices, returns; admin orders/returns
│   │   ├── vendors/          seller stores, seller delivery, sell-on-Trustlon leads; admin vendors
│   │   ├── partners/         B2B and affiliates
│   │   ├── finance/          settlements, payouts, journals, COD bank, write-offs
│   │   ├── support/          tickets, support desk, calls and CSAT, automation
│   │   ├── trust/            trust and safety, counterfeit reports, scan alerts
│   │   ├── logistics/        warehouses, inventory, inbound/outbound, shipping, couriers,
│   │   │                     Fulfilled by Trustlon, badges, COD, self-ship
│   │   ├── platform/         organizations, approvals, staff, dashboard, settings, operations
│   │   ├── site/             site settings, content (banners, pages)
│   │   ├── location/         PIN codes, cities, address rules
│   │   └── health/           /health
│   ├── jobs/                 scheduled jobs (reserved)
│   └── utils/                small pure helpers: money, GST, GSTIN, geo, pagination, CSV ...
└── test/                     end-to-end tests (npm run test:e2e)
```

Example, one feature:

```
modules/logistics/
├── controllers/   logistics, shipping, fulfilment, self-ship (admin + seller routes)
├── services/      warehouses, inbound, inventory, outbound, shipments, couriers, dispatch,
│                  returns-ops, fulfilment, fulfilment-engine, stock-insights, cod, self-ship
├── dto/           warehouse, shipping, fulfilment, self-ship
└── helpers/       stock-math, stock, shipping-rules, product-search
```

## Rules for new code

1. New business area: `src/modules/<area>/` with `controllers/`, `services/`, `dto/` (+ `presenters/`, `helpers/` when needed) and `<area>.module.ts`; import the module in `app.module.ts`.
2. A controller never uses Prisma directly; it calls a service.
3. A service may use another feature's service through Nest injection (export it from its module); never import another feature's controller.
4. Admin routes: `@AdminController('<path>')` + `@Can('<module>', '<action>')`, file `admin-<name>.controller.ts`, registered in `modules/admin/admin.module.ts`.
5. Pure rules (no database) go in `helpers/` with a `*.spec.ts` next to them.
6. Database changes: edit `prisma/schema/<area>.prisma`, add a migration folder, run `npx prisma migrate deploy && npx prisma generate`.
7. Imports are relative paths (no path aliases), so `nest build` output runs with plain `node dist/main.js` everywhere.

## Deploy notes (unchanged by this restructure)

- API URLs are the same; no app needs a change.
- Build `npm run build -w backend`, start `node dist/main.js` (still at `dist/main.js`).
- Prisma schema path `prisma/schema`; migrations unchanged; `npm run db:seed` now runs `prisma/seeds/seed.ts`.
- Vercel entry `api/index.ts` unchanged.

## Where every file moved

For anyone with work on the old paths: move your change to the new file below (contents are the same,
only import paths changed). `git` shows these as renames.

| Old path | New path |
| --- | --- |
| `prisma/backfill-dev-tax.ts` | `prisma/scripts/backfill-dev-tax.ts` |
| `prisma/grant-role.ts` | `prisma/scripts/grant-role.ts` |
| `prisma/import-cities.ts` | `prisma/scripts/import-cities.ts` |
| `prisma/import-pincodes.ts` | `prisma/scripts/import-pincodes.ts` |
| `prisma/seed-account-extras.ts` | `prisma/seeds/seed-account-extras.ts` |
| `prisma/seed-account-more.ts` | `prisma/seeds/seed-account-more.ts` |
| `prisma/seed-account.ts` | `prisma/seeds/seed-account.ts` |
| `prisma/seed-admin.ts` | `prisma/seeds/seed-admin.ts` |
| `prisma/seed-local.ts` | `prisma/seeds/seed-local.ts` |
| `prisma/seed-logistics.ts` | `prisma/seeds/seed-logistics.ts` |
| `prisma/seed-operations.ts` | `prisma/seeds/seed-operations.ts` |
| `prisma/seed-self-ship.ts` | `prisma/seeds/seed-self-ship.ts` |
| `prisma/seed.ts` | `prisma/seeds/seed.ts` |
| `middlewares/admin/admin-common.module.ts` | `common/admin/admin-common.module.ts` |
| `middlewares/admin/audit.service.ts` | `common/admin/audit.service.ts` |
| `middlewares/admin/ip-allowlist.ts` | `common/admin/ip-allowlist.ts` |
| `middlewares/admin/metadata.ts` | `common/admin/metadata.ts` |
| `middlewares/admin/permissions.service.ts` | `common/admin/permissions.service.ts` |
| `middlewares/admin/permissions.ts` | `common/admin/permissions.ts` |
| `middlewares/admin/platform-roles.ts` | `common/admin/platform-roles.ts` |
| `middlewares/auth/auth-common.module.ts` | `common/auth/auth-common.module.ts` |
| `middlewares/auth/auth-user.ts` | `common/auth/auth-user.ts` |
| `middlewares/admin/decorators.ts` | `common/decorators/admin.decorators.ts` |
| `middlewares/auth/decorators.ts` | `common/decorators/auth.decorators.ts` |
| `middlewares/admin/admin-query.ts` | `common/dto/admin-list.query.ts` |
| `modules/admin/shared.ts` | `common/dto/admin-shared.dto.ts` |
| `middlewares/admin/admin.guard.ts` | `common/guards/admin.guard.ts` |
| `middlewares/auth/jwt-auth.guard.ts` | `common/guards/jwt-auth.guard.ts` |
| `middlewares/auth/optional-jwt-auth.guard.ts` | `common/guards/optional-jwt-auth.guard.ts` |
| `middlewares/auth/roles.guard.ts` | `common/guards/roles.guard.ts` |
| `database/prisma.module.ts` | `infrastructure/database/prisma.module.ts` |
| `database/prisma.service.ts` | `infrastructure/database/prisma.service.ts` |
| `modules/notifications/notification-queue.service.ts` | `infrastructure/notifications/notification-queue.service.ts` |
| `modules/notifications/notifications.module.ts` | `infrastructure/notifications/notifications.module.ts` |
| `modules/notifications/otp-sender.ts` | `infrastructure/notifications/otp-sender.ts` |
| `utils/pdf/pdf-document.ts` | `infrastructure/pdf/pdf-document.ts` |
| `utils/security/crypto.ts` | `infrastructure/security/crypto.ts` |
| `utils/security/security.module.ts` | `infrastructure/security/security.module.ts` |
| `utils/security/totp.spec.ts` | `infrastructure/security/totp.spec.ts` |
| `utils/security/totp.ts` | `infrastructure/security/totp.ts` |
| `utils/storage/file-storage.ts` | `infrastructure/storage/file-storage.ts` |
| `modules/auth/staff/admin-auth.module.ts` | `modules/auth/admin-auth.module.ts` |
| `modules/auth/staff/admin-auth.controller.ts` | `modules/auth/controllers/admin-auth.controller.ts` |
| `modules/auth/auth.controller.ts` | `modules/auth/controllers/auth.controller.ts` |
| `modules/auth/staff/dto.ts` | `modules/auth/dto/admin-auth.dto.ts` |
| `modules/auth/auth.presenter.ts` | `modules/auth/presenters/auth.presenter.ts` |
| `modules/auth/staff/admin-auth.service.ts` | `modules/auth/services/admin-auth.service.ts` |
| `modules/auth/staff/admin-refresh-cookie.ts` | `modules/auth/services/admin-refresh-cookie.ts` |
| `modules/auth/auth.service.ts` | `modules/auth/services/auth.service.ts` |
| `modules/auth/refresh-cookie.ts` | `modules/auth/services/refresh-cookie.ts` |
| `modules/catalog/authenticity/authenticity.module.ts` | `modules/catalog/authenticity.module.ts` |
| `modules/admin/catalog/catalog.controller.ts` | `modules/catalog/controllers/admin-catalog.controller.ts` |
| `modules/admin/products/products.controller.ts` | `modules/catalog/controllers/admin-products.controller.ts` |
| `modules/catalog/authenticity/authenticity.controller.ts` | `modules/catalog/controllers/authenticity.controller.ts` |
| `modules/catalog/catalog.controller.ts` | `modules/catalog/controllers/catalog.controller.ts` |
| `modules/catalog/home/home.controller.ts` | `modules/catalog/controllers/home.controller.ts` |
| `modules/catalog/marketing/marketing.controller.ts` | `modules/catalog/controllers/marketing.controller.ts` |
| `modules/catalog/reviews/reviews.controller.ts` | `modules/catalog/controllers/reviews.controller.ts` |
| `modules/admin/catalog/dto.ts` | `modules/catalog/dto/admin-catalog.dto.ts` |
| `modules/admin/products/dto.ts` | `modules/catalog/dto/admin-products.dto.ts` |
| `modules/catalog/authenticity/dto.ts` | `modules/catalog/dto/authenticity.dto.ts` |
| `modules/catalog/marketing/dto.ts` | `modules/catalog/dto/marketing.dto.ts` |
| `modules/catalog/reviews/dto.ts` | `modules/catalog/dto/reviews.dto.ts` |
| `modules/catalog/catalog.queries.ts` | `modules/catalog/helpers/catalog.queries.ts` |
| `modules/catalog/marketing/marketing.events.ts` | `modules/catalog/helpers/marketing.events.ts` |
| `modules/catalog/reviews/review-checks.ts` | `modules/catalog/helpers/review-checks.ts` |
| `modules/catalog/search-text.spec.ts` | `modules/catalog/helpers/search-text.spec.ts` |
| `modules/catalog/search-text.ts` | `modules/catalog/helpers/search-text.ts` |
| `modules/catalog/home/home.module.ts` | `modules/catalog/home.module.ts` |
| `modules/catalog/marketing/marketing.module.ts` | `modules/catalog/marketing.module.ts` |
| `modules/catalog/product.presenter.ts` | `modules/catalog/presenters/product.presenter.ts` |
| `modules/catalog/reviews/reviews.module.ts` | `modules/catalog/reviews.module.ts` |
| `modules/admin/catalog/catalog.service.ts` | `modules/catalog/services/admin-catalog.service.ts` |
| `modules/admin/products/bulk.service.ts` | `modules/catalog/services/admin-products-bulk.service.ts` |
| `modules/admin/products/products.service.ts` | `modules/catalog/services/admin-products.service.ts` |
| `modules/catalog/authenticity/authenticity.service.ts` | `modules/catalog/services/authenticity.service.ts` |
| `modules/catalog/categories.service.ts` | `modules/catalog/services/categories.service.ts` |
| `modules/catalog/home/home.service.ts` | `modules/catalog/services/home.service.ts` |
| `modules/catalog/marketing/marketing.service.ts` | `modules/catalog/services/marketing.service.ts` |
| `modules/catalog/pricing.service.ts` | `modules/catalog/services/pricing.service.ts` |
| `modules/catalog/product-search.service.spec.ts` | `modules/catalog/services/product-search.service.spec.ts` |
| `modules/catalog/product-search.service.ts` | `modules/catalog/services/product-search.service.ts` |
| `modules/catalog/products.service.ts` | `modules/catalog/services/products.service.ts` |
| `modules/catalog/home/recommendations.service.ts` | `modules/catalog/services/recommendations.service.ts` |
| `modules/catalog/reviews/reviews.service.ts` | `modules/catalog/services/reviews.service.ts` |
| `modules/catalog/search.service.ts` | `modules/catalog/services/search.service.ts` |
| `modules/admin/finance/finance.controller.ts` | `modules/finance/controllers/admin-finance.controller.ts` |
| `modules/admin/finance/dto.ts` | `modules/finance/dto/admin-finance.dto.ts` |
| `modules/admin/finance/finance.service.ts` | `modules/finance/services/admin-finance.service.ts` |
| `modules/admin/support-ops/cod-bank.service.ts` | `modules/finance/services/cod-bank.service.ts` |
| `modules/admin/operations/finance-ops.service.ts` | `modules/finance/services/finance-ops.service.ts` |
| `modules/admin/support-ops/journals.service.ts` | `modules/finance/services/journals.service.ts` |
| `modules/admin/support-ops/payouts.service.ts` | `modules/finance/services/payouts.service.ts` |
| `modules/admin/support-ops/writeoffs.service.ts` | `modules/finance/services/writeoffs.service.ts` |
| `modules/health/health.controller.ts` | `modules/health/controllers/health.controller.ts` |
| `modules/hyperlocal/location/location.controller.ts` | `modules/location/controllers/location.controller.ts` |
| `modules/hyperlocal/location/data/iso-3166.data.ts` | `modules/location/data/iso-3166.data.ts` |
| `modules/hyperlocal/location/address-rules.ts` | `modules/location/helpers/address-rules.ts` |
| `modules/hyperlocal/location/location.module.ts` | `modules/location/location.module.ts` |
| `modules/hyperlocal/location/city-search.service.ts` | `modules/location/services/city-search.service.ts` |
| `modules/hyperlocal/location/pincode.service.ts` | `modules/location/services/pincode.service.ts` |
| `modules/admin/logistics-ops/fulfilment.controller.ts` | `modules/logistics/controllers/fulfilment.controller.ts` |
| `modules/admin/logistics-ops/logistics.controller.ts` | `modules/logistics/controllers/logistics.controller.ts` |
| `modules/admin/logistics-ops/self-ship.controller.ts` | `modules/logistics/controllers/self-ship.controller.ts` |
| `modules/admin/logistics-ops/shipping.controller.ts` | `modules/logistics/controllers/shipping.controller.ts` |
| `modules/admin/logistics-ops/fulfilment.dto.ts` | `modules/logistics/dto/fulfilment.dto.ts` |
| `modules/admin/logistics-ops/self-ship.dto.ts` | `modules/logistics/dto/self-ship.dto.ts` |
| `modules/admin/logistics-ops/shipping.dto.ts` | `modules/logistics/dto/shipping.dto.ts` |
| `modules/admin/logistics-ops/dto.ts` | `modules/logistics/dto/warehouse.dto.ts` |
| `modules/admin/logistics-ops/product-search.ts` | `modules/logistics/helpers/product-search.ts` |
| `modules/admin/logistics-ops/shipping.ts` | `modules/logistics/helpers/shipping-rules.ts` |
| `modules/admin/logistics-ops/stock-math.ts` | `modules/logistics/helpers/stock-math.ts` |
| `modules/admin/logistics-ops/stock.ts` | `modules/logistics/helpers/stock.ts` |
| `modules/admin/logistics-ops/cod.service.ts` | `modules/logistics/services/cod.service.ts` |
| `modules/admin/logistics-ops/couriers.service.ts` | `modules/logistics/services/couriers.service.ts` |
| `modules/admin/logistics-ops/dispatch.service.ts` | `modules/logistics/services/dispatch.service.ts` |
| `modules/admin/logistics-ops/fulfilment-engine.service.ts` | `modules/logistics/services/fulfilment-engine.service.ts` |
| `modules/admin/logistics-ops/fulfilment.service.ts` | `modules/logistics/services/fulfilment.service.ts` |
| `modules/admin/logistics-ops/inbound.service.ts` | `modules/logistics/services/inbound.service.ts` |
| `modules/admin/logistics-ops/inventory.service.ts` | `modules/logistics/services/inventory.service.ts` |
| `modules/admin/logistics-ops/outbound.service.ts` | `modules/logistics/services/outbound.service.ts` |
| `modules/admin/logistics-ops/returns-ops.service.ts` | `modules/logistics/services/returns-ops.service.ts` |
| `modules/admin/logistics-ops/self-ship.service.ts` | `modules/logistics/services/self-ship.service.ts` |
| `modules/admin/logistics-ops/shipments.service.ts` | `modules/logistics/services/shipments.service.ts` |
| `modules/admin/logistics-ops/stock-insights.service.ts` | `modules/logistics/services/stock-insights.service.ts` |
| `modules/admin/logistics-ops/warehouses.service.ts` | `modules/logistics/services/warehouses.service.ts` |
| `modules/orders/checkout/checkout.module.ts` | `modules/orders/checkout.module.ts` |
| `modules/admin/orders/orders.controller.ts` | `modules/orders/controllers/admin-orders.controller.ts` |
| `modules/admin/returns/returns.controller.ts` | `modules/orders/controllers/admin-returns.controller.ts` |
| `modules/orders/checkout/checkout.controller.ts` | `modules/orders/controllers/checkout.controller.ts` |
| `modules/orders/orders.controller.ts` | `modules/orders/controllers/orders.controller.ts` |
| `modules/orders/returns/returns.controller.ts` | `modules/orders/controllers/returns.controller.ts` |
| `modules/orders/cart/shopping.controller.ts` | `modules/orders/controllers/shopping.controller.ts` |
| `modules/admin/orders/dto.ts` | `modules/orders/dto/admin-orders.dto.ts` |
| `modules/admin/returns/dto.ts` | `modules/orders/dto/admin-returns.dto.ts` |
| `modules/orders/cart/dto.ts` | `modules/orders/dto/cart.dto.ts` |
| `modules/orders/checkout/dto.ts` | `modules/orders/dto/checkout.dto.ts` |
| `modules/orders/dto.ts` | `modules/orders/dto/orders.dto.ts` |
| `modules/orders/returns/dto.ts` | `modules/orders/dto/returns.dto.ts` |
| `modules/orders/cart/coupon-rules.ts` | `modules/orders/helpers/coupon-rules.ts` |
| `modules/orders/order-rules.ts` | `modules/orders/helpers/order-rules.ts` |
| `modules/orders/returns/return-rules.ts` | `modules/orders/helpers/return-rules.ts` |
| `modules/orders/cart/shopping.listener.ts` | `modules/orders/listeners/shopping.listener.ts` |
| `modules/orders/order.presenter.ts` | `modules/orders/presenters/order.presenter.ts` |
| `modules/orders/returns/return.presenter.ts` | `modules/orders/presenters/return.presenter.ts` |
| `modules/orders/returns/returns.module.ts` | `modules/orders/returns.module.ts` |
| `modules/admin/orders/orders.service.ts` | `modules/orders/services/admin-orders.service.ts` |
| `modules/admin/returns/returns.service.ts` | `modules/orders/services/admin-returns.service.ts` |
| `modules/orders/cart/cart.service.spec.ts` | `modules/orders/services/cart.service.spec.ts` |
| `modules/orders/cart/cart.service.ts` | `modules/orders/services/cart.service.ts` |
| `modules/orders/checkout/checkout.service.ts` | `modules/orders/services/checkout.service.ts` |
| `modules/orders/checkout/checkout.spec.ts` | `modules/orders/services/checkout.spec.ts` |
| `modules/orders/invoice.service.ts` | `modules/orders/services/invoice.service.ts` |
| `modules/orders/orders.service.ts` | `modules/orders/services/orders.service.ts` |
| `modules/orders/checkout/payments.mock.spec.ts` | `modules/orders/services/payments.mock.spec.ts` |
| `modules/orders/checkout/payments.service.ts` | `modules/orders/services/payments.service.ts` |
| `modules/admin/support-ops/reassignment.service.ts` | `modules/orders/services/reassignment.service.ts` |
| `modules/orders/cart/recently-viewed.service.ts` | `modules/orders/services/recently-viewed.service.ts` |
| `modules/orders/returns/returns.service.ts` | `modules/orders/services/returns.service.ts` |
| `modules/orders/cart/wishlist.service.ts` | `modules/orders/services/wishlist.service.ts` |
| `modules/orders/cart/shopping.module.ts` | `modules/orders/shopping.module.ts` |
| `modules/partners/affiliate/affiliate.module.ts` | `modules/partners/affiliate.module.ts` |
| `modules/partners/b2b/b2b.module.ts` | `modules/partners/b2b.module.ts` |
| `modules/partners/affiliate/affiliate.controller.ts` | `modules/partners/controllers/affiliate.controller.ts` |
| `modules/partners/b2b/b2b.controller.ts` | `modules/partners/controllers/b2b.controller.ts` |
| `modules/partners/b2b/dto.ts` | `modules/partners/dto/b2b.dto.ts` |
| `modules/partners/affiliate/referral.listener.ts` | `modules/partners/listeners/referral.listener.ts` |
| `modules/partners/affiliate/affiliate.service.ts` | `modules/partners/services/affiliate.service.ts` |
| `modules/partners/b2b/b2b.service.ts` | `modules/partners/services/b2b.service.ts` |
| `modules/admin/dashboard/dashboard.controller.ts` | `modules/platform/controllers/admin-dashboard.controller.ts` |
| `modules/admin/operations/operations.controller.ts` | `modules/platform/controllers/admin-operations.controller.ts` |
| `modules/admin/platform/platform.controller.ts` | `modules/platform/controllers/admin-platform.controller.ts` |
| `modules/admin/settings/settings.controller.ts` | `modules/platform/controllers/admin-settings.controller.ts` |
| `modules/admin/staff/staff.controller.ts` | `modules/platform/controllers/admin-staff.controller.ts` |
| `modules/admin/operations/dto.ts` | `modules/platform/dto/operations.dto.ts` |
| `modules/admin/platform/dto.ts` | `modules/platform/dto/platform.dto.ts` |
| `modules/admin/staff/dto.ts` | `modules/platform/dto/staff.dto.ts` |
| `modules/admin/platform/trustlon-id.ts` | `modules/platform/helpers/trustlon-id.ts` |
| `modules/admin/platform/access.service.ts` | `modules/platform/services/access.service.ts` |
| `modules/admin/platform/approvals.service.ts` | `modules/platform/services/approvals.service.ts` |
| `modules/admin/dashboard/dashboard.service.ts` | `modules/platform/services/dashboard.service.ts` |
| `modules/admin/platform/governance.service.ts` | `modules/platform/services/governance.service.ts` |
| `modules/admin/platform/organizations.service.ts` | `modules/platform/services/organizations.service.ts` |
| `modules/admin/operations/purchase-orders.service.ts` | `modules/platform/services/purchase-orders.service.ts` |
| `modules/admin/staff/staff.service.ts` | `modules/platform/services/staff.service.ts` |
| `modules/admin/content/content.controller.ts` | `modules/site/controllers/admin-content.controller.ts` |
| `modules/site/site.controller.ts` | `modules/site/controllers/site.controller.ts` |
| `modules/admin/content/dto.ts` | `modules/site/dto/admin-content.dto.ts` |
| `modules/site/site-settings.schema.spec.ts` | `modules/site/helpers/site-settings.schema.spec.ts` |
| `modules/site/site-settings.schema.ts` | `modules/site/helpers/site-settings.schema.ts` |
| `modules/admin/content/content.service.ts` | `modules/site/services/admin-content.service.ts` |
| `modules/site/site-settings.service.ts` | `modules/site/services/site-settings.service.ts` |
| `modules/admin/support-ops/support-ops.controller.ts` | `modules/support/controllers/admin-support-ops.controller.ts` |
| `modules/support/support.controller.ts` | `modules/support/controllers/support.controller.ts` |
| `modules/admin/support-ops/dto.ts` | `modules/support/dto/admin-support-ops.dto.ts` |
| `modules/support/dto.ts` | `modules/support/dto/support.dto.ts` |
| `modules/admin/support-ops/system-actor.ts` | `modules/support/helpers/system-actor.ts` |
| `modules/admin/support-ops/automation.service.ts` | `modules/support/services/automation.service.ts` |
| `modules/admin/support-ops/calls-csat.service.ts` | `modules/support/services/calls-csat.service.ts` |
| `modules/admin/support-ops/support-ops.service.ts` | `modules/support/services/support-ops.service.ts` |
| `modules/support/support.service.ts` | `modules/support/services/support.service.ts` |
| `modules/admin/operations/tickets.service.ts` | `modules/support/services/tickets.service.ts` |
| `modules/admin/support-ops/tools.service.ts` | `modules/support/services/tools.service.ts` |
| `modules/admin/trust/trust.controller.ts` | `modules/trust/controllers/admin-trust.controller.ts` |
| `modules/admin/trust/dto.ts` | `modules/trust/dto/admin-trust.dto.ts` |
| `modules/admin/trust/trust.service.ts` | `modules/trust/services/admin-trust.service.ts` |
| `modules/admin/support-ops/counterfeit.service.ts` | `modules/trust/services/counterfeit.service.ts` |
| `modules/admin/operations/trust-ops.service.ts` | `modules/trust/services/trust-ops.service.ts` |
| `modules/users/account/account.module.ts` | `modules/users/account.module.ts` |
| `modules/users/addresses/addresses.module.ts` | `modules/users/addresses.module.ts` |
| `modules/users/account/account.controller.ts` | `modules/users/controllers/account.controller.ts` |
| `modules/users/addresses/addresses.controller.ts` | `modules/users/controllers/addresses.controller.ts` |
| `modules/admin/customers/customers.controller.ts` | `modules/users/controllers/admin-customers.controller.ts` |
| `modules/users/price-alerts/price-alerts.controller.ts` | `modules/users/controllers/price-alerts.controller.ts` |
| `modules/users/settings/settings.controller.ts` | `modules/users/controllers/settings.controller.ts` |
| `modules/users/wallet/wallet.controller.ts` | `modules/users/controllers/wallet.controller.ts` |
| `modules/users/addresses/dto.ts` | `modules/users/dto/addresses.dto.ts` |
| `modules/admin/customers/dto.ts` | `modules/users/dto/admin-customers.dto.ts` |
| `modules/users/settings/dto.ts` | `modules/users/dto/settings.dto.ts` |
| `modules/users/settings/notification-preferences.ts` | `modules/users/helpers/notification-preferences.ts` |
| `modules/users/settings/user-agent.spec.ts` | `modules/users/helpers/user-agent.spec.ts` |
| `modules/users/settings/user-agent.ts` | `modules/users/helpers/user-agent.ts` |
| `modules/users/price-alerts/price-alerts.module.ts` | `modules/users/price-alerts.module.ts` |
| `modules/users/account/account.service.ts` | `modules/users/services/account.service.ts` |
| `modules/users/addresses/addresses.service.ts` | `modules/users/services/addresses.service.ts` |
| `modules/admin/customers/customers.service.ts` | `modules/users/services/admin-customers.service.ts` |
| `modules/users/price-alerts/price-alerts.service.ts` | `modules/users/services/price-alerts.service.ts` |
| `modules/users/settings/settings.service.ts` | `modules/users/services/settings.service.ts` |
| `modules/users/wallet/wallet.service.ts` | `modules/users/services/wallet.service.ts` |
| `modules/users/settings/settings.module.ts` | `modules/users/settings.module.ts` |
| `modules/users/wallet/wallet.module.ts` | `modules/users/wallet.module.ts` |
| `modules/admin/vendors/vendors.controller.ts` | `modules/vendors/controllers/admin-vendors.controller.ts` |
| `modules/partners/sell/sell.controller.ts` | `modules/vendors/controllers/sell.controller.ts` |
| `modules/partners/stores/seller-delivery.controller.ts` | `modules/vendors/controllers/seller-delivery.controller.ts` |
| `modules/partners/stores/stores.controller.ts` | `modules/vendors/controllers/stores.controller.ts` |
| `modules/admin/vendors/dto.ts` | `modules/vendors/dto/admin-vendors.dto.ts` |
| `modules/partners/sell/dto.ts` | `modules/vendors/dto/sell.dto.ts` |
| `modules/partners/stores/store-products.dto.ts` | `modules/vendors/dto/store-products.dto.ts` |
| `modules/partners/stores/dto.ts` | `modules/vendors/dto/stores.dto.ts` |
| `modules/partners/sell/fees.spec.ts` | `modules/vendors/helpers/fees.spec.ts` |
| `modules/partners/sell/fees.ts` | `modules/vendors/helpers/fees.ts` |
| `modules/partners/stores/local-rules.spec.ts` | `modules/vendors/helpers/local-rules.spec.ts` |
| `modules/partners/stores/local-rules.ts` | `modules/vendors/helpers/local-rules.ts` |
| `modules/partners/stores/store.presenter.ts` | `modules/vendors/presenters/store.presenter.ts` |
| `modules/partners/sell/sell.module.ts` | `modules/vendors/sell.module.ts` |
| `modules/admin/vendors/vendors.service.ts` | `modules/vendors/services/admin-vendors.service.ts` |
| `modules/partners/sell/sell.service.ts` | `modules/vendors/services/sell.service.ts` |
| `modules/partners/stores/seller-delivery.service.ts` | `modules/vendors/services/seller-delivery.service.ts` |
| `modules/partners/stores/stores.service.ts` | `modules/vendors/services/stores.service.ts` |
| `modules/partners/stores/stores.module.ts` | `modules/vendors/stores.module.ts` |
| `middlewares/admin/csv.ts` | `utils/csv.ts` |
| `utils/validation/is-mobile.ts` | `utils/is-mobile.ts` |
| `utils/http/pagination.ts` | `utils/pagination.ts` |
| `utils/shopper/shopper.ts` | `utils/shopper.ts` |
