// Typed fixtures captured read-only from bumpa-redirect-dev.myshopify.com on
// 2026-12-14 (Admin API 2026-10). Product, variant and metaobject IDs, titles,
// series values and prices are real. Image URLs are omitted (placeholder
// thumbnails are drawn in demo mode) and media IDs are fixture IDs.
// Products marked `synthetic: true` are invented to cover scenarios the dev
// store cannot yet show; they are labeled as such in demo mode.

import type { BrandRecord, FamilyRecord, MetaRef, ProductRecord, VariantRecord } from "../app/lib/domain/types";

export const FIXTURE_SHOP = "bumpa-redirect-dev.myshopify.com";
export const FIXTURE_CAPTURED_AT = "2026-12-14T02:55:00Z";

export const DIVISIONS: Record<string, MetaRef> = {
  "gid://shopify/Metaobject/719601795137": { id: "gid://shopify/Metaobject/719601795137", handle: "toys-and-collectibles", name: "Toys & Collectibles" },
  "gid://shopify/Metaobject/719601827905": { id: "gid://shopify/Metaobject/719601827905", handle: "3d-printing", name: "3D Printing" },
  "gid://shopify/Metaobject/719601860673": { id: "gid://shopify/Metaobject/719601860673", handle: "experiences", name: "Experiences" },
  "gid://shopify/Metaobject/719601893441": { id: "gid://shopify/Metaobject/719601893441", handle: "gifts-and-merch", name: "Gifts & Merch" },
};

const BUMPA = "gid://shopify/Metaobject/719601958977";
export const BRANDS: Record<string, BrandRecord> = {
  [BUMPA]: { id: BUMPA, handle: "bumpa-built", name: "Bumpa Built", brandType: "Master brand", parentBrandId: null },
  "gid://shopify/Metaobject/719602712641": { id: "gid://shopify/Metaobject/719602712641", handle: "zorbles", name: "Zorbles", brandType: "Sub-brand", parentBrandId: BUMPA },
  "gid://shopify/Metaobject/719602745409": { id: "gid://shopify/Metaobject/719602745409", handle: "orbix", name: "Orbix", brandType: "Sub-brand", parentBrandId: BUMPA },
  "gid://shopify/Metaobject/719602778177": { id: "gid://shopify/Metaobject/719602778177", handle: "bippits", name: "Bippits", brandType: "Sub-brand", parentBrandId: BUMPA },
  "gid://shopify/Metaobject/719601991745": { id: "gid://shopify/Metaobject/719601991745", handle: "bambu-lab", name: "Bambu Lab", brandType: "Third-party brand", parentBrandId: null },
};

const TOYS = "gid://shopify/Metaobject/719601795137";
const BIPPITS = "gid://shopify/Metaobject/719602778177";
const fam = (id: string, handle: string, name: string, brandId: string | null, divisionId: string | null): FamilyRecord => ({
  id: `gid://shopify/Metaobject/${id}`,
  handle,
  name,
  brandId,
  divisionId,
  template: null,
  defaults: {},
});

export const FAMILIES: Record<string, FamilyRecord> = Object.fromEntries(
  [
    fam("719602876481", "bitty-bippits", "Bitty Bippits", BIPPITS, TOYS),
    fam("719602909249", "pocket-bippits", "Pocket Bippits", BIPPITS, TOYS),
    fam("719602942017", "keychain-bippits", "Keychain Bippits", BIPPITS, TOYS),
    fam("719602974785", "colossal-bippits", "Colossal Bippits", BIPPITS, TOYS),
    fam("719603007553", "clicky-bippits", "Clicky Bippits", BIPPITS, TOYS),
    fam("719603040321", "fidget-bippits", "Fidget Bippits", BIPPITS, TOYS),
    fam("719603073089", "jumbo-bippits", "Jumbo Bippits", BIPPITS, TOYS),
    fam("719603105857", "classic-bippits", "Classic Bippits", BIPPITS, TOYS),
    fam("719603138625", "fun-size-bippits", "Fun Size Bippits", BIPPITS, TOYS),
    fam("719603171393", "zorbles-core", "Zorbles Core", "gid://shopify/Metaobject/719602712641", TOYS),
    fam("719603204161", "zorbles-accessories", "Zorbles Accessories", "gid://shopify/Metaobject/719602712641", TOYS),
    fam("719603236929", "orbix-core", "Orbix Core", "gid://shopify/Metaobject/719602745409", TOYS),
    fam("719905947713", "seasonal-bippits", "Seasonal Bippits", null, null),
    fam("719906275393", "filament", "Filament", null, null),
    fam("719906832449", "wholesale-packs", "Wholesale Packs", null, null),
  ].map((f) => [f.id, f]),
);

/** Pocket Bippits: 90 characters in native position order, with their custom.category series. */
const POCKET: [string, string][] = [
  ["Alligator", "Reptiles & Amphibians"], ["Ankylosaurus", "Dinosaurs"], ["Axolotl", "Reptiles & Amphibians"], ["Bearded Dragon", "Reptiles & Amphibians"],
  ["Bee-Classic", "Bugs"], ["Black Bear", "Wild"], ["Bronto", "Dinosaurs"], ["Brown Bear", "Wild"], ["Capybara", "Wild"], ["Cat-Orange", "Pets"],
  ["Cat-Black", "Pets"], ["Cat-White", "Pets"], ["Cat-Calico", "Pets"], ["Cockatiel", "Pets"], ["Cow-Black", "Farm"], ["Duck", "Farm"],
  ["Fish-Clown Fish", "Ocean"], ["Fish-Blue Tang", "Ocean"], ["Fish-Yellow Fin", "Ocean"], ["Frog", "Reptiles & Amphibians"],
  ["Gecko-Orange", "Reptiles & Amphibians"], ["Gecko-Yellow", "Reptiles & Amphibians"], ["Giraffe-Orange", "Wild"], ["Giraffe-Rainbow", "Wild"],
  ["Goat", "Farm"], ["Hamster", "Pets"], ["Koala", "Wild"], ["Lobster", "Ocean"], ["Lovebird-Blue", "Pets"], ["Lovebird-Orange", "Pets"],
  ["Mallard", "Wild"], ["Octopus-Pink", "Ocean"], ["Opossum", "Wild"], ["Owl", "Wild"], ["Panda Bear", "Wild"], ["Pig", "Farm"],
  ["Platypus", "Wild"], ["Platypus Detective", "Novelty"], ["Pteradactyl", "Dinosaurs"], ["Raccoon", "Wild"], ["Red Panda", "Wild"],
  ["Rooster-White", "Farm"], ["Seal", "Ocean"], ["Sea Turtle", "Ocean"], ["Sheep-White", "Farm"], ["Sloth", "Wild"], ["Stegosaurus", "Dinosaurs"],
  ["TRex", "Dinosaurs"], ["Triceratops", "Dinosaurs"], ["Red Squirrel", "Wild"], ["Lion", "Wild"], ["Tiger-Orange", "Wild"], ["German Shepherd", "Pets"],
  ["Yorkie", "Pets"], ["Flamingo", "Wild"], ["Kangaroo", "Wild"], ["Pony-Black", "Farm"], ["Pony - Brown", "Farm"], ["Skunk", "Wild"],
  ["Elephant", "Wild"], ["Blue crab", "Ocean"], ["Great White Shark", "Ocean"], ["Whale Shark", "Ocean"], ["Monkey", "Wild"], ["Fox", "Wild"],
  ["Skeleton", "Novelty"], ["Spider", "Bugs"], ["Zombie", "Novelty"], ["Black Cat, Halloween 2026", "Novelty"], ["Pelican", "Ocean"],
  ["Blue Whale", "Ocean"], ["Moose", "Wild"], ["Eagle", "Wild"], ["Armadillo", "Wild"], ["Chameleon", "Reptiles & Amphibians"], ["Unicorn", "Fantasy"],
  ["Pegasus", "Fantasy"], ["Bigfoot", "Fantasy"], ["Beaver", "Wild"], ["Bat", "Wild"], ["Hedgehog", "Wild"], ["Golden Retriever", "Pets"],
  ["Pug", "Pets"], ["Tortoise", "Reptiles & Amphibians"], ["Meerkat", "Wild"], ["Orca", "Ocean"], ["Raptor", "Dinosaurs"], ["Spinosaurus", "Dinosaurs"],
  ["Lemur", "Wild"], ["Rat", "Pets"],
];

export const POCKET_BIPPITS_ID = "gid://shopify/Product/10544974659649";

function variant(id: string, position: number, title: string, opts: Partial<VariantRecord> = {}): VariantRecord {
  return {
    id,
    position,
    title,
    options: { Character: title },
    sku: null,
    barcodes: [],
    price: "4.99",
    compareAtPrice: null,
    availableForSale: true,
    inventoryQuantity: 0,
    mediaId: `gid://shopify/MediaImage/fixture-${id.split("/").pop()}`,
    imageUrl: null,
    metafields: {},
    ...opts,
  };
}

function pocketBippits(): ProductRecord {
  const base = 51592089600065;
  const variants = POCKET.map(([title, series], i) =>
    variant(`gid://shopify/ProductVariant/${base + i * 32768}`, i + 1, title, { metafields: { category: series, variant_format: "Single" } }),
  );
  return {
    id: POCKET_BIPPITS_ID,
    title: "Pocket Bippits",
    handle: "mystery-eggimals",
    status: "ACTIVE",
    vendor: "Bumpa Built",
    productType: "Bippits",
    descriptionHtml: "<p>Pocket-sized, 3D printed collectible fidgets.</p>",
    tags: ["brand:bippits", "dept:toys", "line:pocket-bippits", "theme:animals", "theme:aquatic", "theme:dinosaurs", "theme:fantasy"],
    seoTitle: null,
    seoDescription: null,
    category: "Toys & Games > Toys > Dolls, Playsets & Toy Figures > Action & Toy Figures > Animal Figures",
    updatedAt: "2026-12-13T21:00:55Z",
    publications: [
      { id: "gid://shopify/Publication/148499890241", name: "Online Store", isPublished: true },
      { id: "gid://shopify/Publication/148500054081", name: "Shop", isPublished: true },
      { id: "gid://shopify/Publication/148500119617", name: "Point of Sale", isPublished: true },
      { id: "gid://shopify/Publication/246292283457", name: "Bumpa Redirect Dev Headless", isPublished: true },
    ],
    options: [{ id: "gid://shopify/ProductOption/13527110451265", name: "Character", position: 1 }],
    media: [
      { id: "gid://shopify/MediaImage/fixture-pb-hero", alt: null, url: null, status: "READY", mediaContentType: "IMAGE" },
      { id: "gid://shopify/MediaImage/fixture-pb-alt", alt: null, url: null, status: "READY", mediaContentType: "IMAGE" },
      ...variants.map((v) => ({ id: v.mediaId!, alt: null, url: null, status: "READY" as const, mediaContentType: "IMAGE" as const })),
    ],
    metafields: { product_family: "gid://shopify/Metaobject/719602909249", tagline: "Tiny prints. Big personalities." },
    metafieldDigests: {},
    variants,
  };
}

function jumboSkeleton(): ProductRecord {
  return {
    id: "gid://shopify/Product/10544964829249",
    title: "Jumbo Bippits Snake Skeleton",
    handle: "jumbo-bippits-snake-skeleton",
    status: "ACTIVE",
    vendor: "Bumpa Built",
    productType: "Bippits",
    descriptionHtml: "",
    tags: ["brand:bippits", "dept:toys", "line:jumbo-bippits", "theme:animals"],
    seoTitle: null,
    seoDescription: null,
    category: "Toys & Games > Toys > Dolls, Playsets & Toy Figures > Action & Toy Figures > Animal Figures",
    updatedAt: "2026-12-13T21:00:50Z",
    publications: [
      { id: "gid://shopify/Publication/148500119617", name: "Point of Sale", isPublished: true },
      { id: "gid://shopify/Publication/148500054081", name: "Shop", isPublished: true },
      { id: "gid://shopify/Publication/246292283457", name: "Bumpa Redirect Dev Headless", isPublished: true },
    ],
    options: [{ id: "gid://shopify/ProductOption/13527099539521", name: "Title", position: 1 }],
    media: [{ id: "gid://shopify/MediaImage/47577528041537", alt: "", url: null, status: "READY", mediaContentType: "IMAGE" }],
    metafields: { product_family: "gid://shopify/Metaobject/719603073089" },
    metafieldDigests: {},
    variants: [variant("gid://shopify/ProductVariant/51592041824321", 1, "Default Title", { price: "50.00", mediaId: null, options: { Title: "Default Title" } })],
  };
}

function synthetic(id: number, title: string, family: string, extra: Partial<ProductRecord> = {}): ProductRecord & { synthetic: true } {
  return {
    synthetic: true,
    id: `gid://shopify/Product/fixture-${id}`,
    title,
    handle: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    status: "DRAFT",
    vendor: "Bumpa Built",
    productType: "",
    descriptionHtml: "",
    tags: [],
    seoTitle: null,
    seoDescription: null,
    category: null,
    updatedAt: "2026-12-12T15:00:00Z",
    publications: [],
    options: [{ id: `gid://shopify/ProductOption/fixture-${id}`, name: "Title", position: 1 }],
    media: [],
    metafields: { product_family: family },
    metafieldDigests: {},
    variants: [variant(`gid://shopify/ProductVariant/fixture-${id}-1`, 1, "Default Title", { mediaId: null, options: { Title: "Default Title" }, price: "12.99" })],
    ...extra,
  };
}

export function buildFixtureProducts(): ProductRecord[] {
  return [
    pocketBippits(),
    jumboSkeleton(),
    synthetic(1, "Zorbles Fidget Toy (demo)", "gid://shopify/Metaobject/719603171393", {
      status: "ACTIVE",
      publications: null,
      tags: ["channel:wholesale-only"],
      variants: ["Lagoon", "Sunset", "Glow"].map((c, i) =>
        variant(`gid://shopify/ProductVariant/fixture-1-${i + 1}`, i + 1, c, { options: { Colorway: c }, price: "14.99", mediaId: null, sku: i === 0 ? "ZRB-LAG" : null }),
      ),
    }),
    synthetic(2, "Orbix Spinner (demo)", "gid://shopify/Metaobject/719603236929"),
    synthetic(3, "PLA Filament 1kg (demo)", "gid://shopify/Metaobject/719906275393", {
      variants: [variant("gid://shopify/ProductVariant/fixture-3-1", 1, "Default Title", { sku: "ZRB-LAG", options: { Title: "Default Title" }, mediaId: null, price: "24.00" })],
    }),
    synthetic(4, "Bippits Wholesale Starter Pack (demo)", "gid://shopify/Metaobject/719906832449", {
      metafields: { product_family: "gid://shopify/Metaobject/719906832449", wholesale_eligible: "true", sales_channel: "Wholesale", case_quantity: "24", inner_pack: "6" },
      tags: ["channel:wholesale-only"],
    }),
  ];
}
