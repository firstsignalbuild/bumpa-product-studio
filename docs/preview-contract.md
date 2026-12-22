# Storefront preview and cache contract (M4)

Status: **Studio side built and tested with simulated requests. Next.js side not built** (needs repo access). Nothing here changes the public storefront.

## Flow

1. In the editor, the user clicks Preview. Studio stores the draft server-side and returns a single-use **code** (5 minutes). Only the code goes into the URL: `${STOREFRONT_PREVIEW_URL}/api/studio-preview?code=…&variant=…`.
2. The Next.js route calls Studio **server to server**: `POST {STUDIO_URL}/preview/exchange`, body `{"code":"…","shop":"bumpa-redirect-dev.myshopify.com"}`, with headers:
   - `X-Studio-Timestamp`: ms since epoch (±5 minutes accepted)
   - `X-Studio-Nonce`: random, never reused
   - `X-Studio-Signature`: hex HMAC-SHA256 with `STOREFRONT_SHARED_SECRET` over `POST\n/preview/exchange\n{timestamp}\n{nonce}\n{body}`
3. Studio answers `200 {session:{productId, variantId, channel, expiresAt}, payload:{kind:"saved"|"unsaved", data}}` with `Cache-Control: no-store` and `X-Robots-Tag: noindex`. Expired, reused, cross-shop, badly signed or replayed requests get `401` with a reason; no secret configured gives `503`.
4. Next.js sets an httpOnly preview cookie (15 minutes), renders the **real** PDP components from `payload.data`, never caches the response, and shows a "Preview" ribbon. Add to cart uses real variant IDs so the dev cart works.

## Payload (`dtcPayload`)

Public allowlisted fields only: title, description, SEO, media with roles, family/brand/division, merchandising fields, safety display fields, variants (id, title, options, price, availability, image, photos, public variant fields) and the resolved default selection (`explicit URL → preferred if available → first available by display order → sold out`). Never included: wholesale tab values, restricted fields, safety evidence, partner files, Admin tokens, metafield digests.

### Variant photos

A variant has one or more photos. `photos` is the resolved list, `[{ id, url, alt }]`: the variant's native image first, then `custom.gallery` in order, without repeats, processed images only. When the shopper picks a variant, show its `photos`; if the list is empty, fall back to the product's `media`.

Outside preview, build the same list from the Storefront API:

```graphql
fragment VariantPhotos on ProductVariant {
  image { id url altText width height }
  gallery: metafield(namespace: "custom", key: "gallery") {
    references(first: 128) {
      nodes { ... on MediaImage { id image { id url altText width height } } }
    }
  }
}
```

Put `image` first, then the `gallery` images, and drop any gallery image whose `url` equals the main one. `gallery` is null until a variant has extra photos.

## Cache invalidation

After every verified save Studio POSTs `{"shop","productId","event":"product.updated"}` to each endpoint listed in Settings → Cache endpoints, signed exactly as above over that endpoint's path. Failures are shown separately from the Shopify save result and never undo the save.

## What the Next.js side must build (owner of that repo)

- `/api/studio-preview` route: verify nothing locally, call the exchange, set the cookie, redirect to the PDP.
- PDP data loader: when the preview cookie is present, use the exchanged payload instead of the Storefront API product.
- `/api/revalidate-product` endpoint: verify the signature, timestamp and nonce, then revalidate the product's tags/paths.
- Keep `custom.category` as the series source; never read `custom.variant_group`.
