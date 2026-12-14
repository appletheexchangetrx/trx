import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  buildApiResponse,
  buildResponse,
  handler,
  isSalePriceActive,
  parsePrice,
} from "./index.ts";

Deno.test("parsePrice supports numeric and currency feed values", () => {
  assertEquals(parsePrice(1299), 1299);
  assertEquals(parsePrice("MYR 1,299.00"), 1299);
  assert(parsePrice("not a price") === Number.POSITIVE_INFINITY);
});

Deno.test("isSalePriceActive enforces the inclusive sale window", () => {
  const start = Date.parse("2026-12-14T00:00:00.000Z");
  const end = Date.parse("2026-12-15T00:00:00.000Z");
  const window = "2026-12-14T00:00:00.000Z/2026-12-15T00:00:00.000Z";

  assertEquals(isSalePriceActive(window, start), true);
  assertEquals(isSalePriceActive(window, end), true);
  assertEquals(isSalePriceActive(window, start - 1), false);
  assertEquals(isSalePriceActive(window, end + 1), false);
  assertEquals(isSalePriceActive("invalid", start), false);
});

Deno.test("buildResponse groups variants and selects the lowest effective-price card", () => {
  const now = Date.now();
  const activeStart = new Date(now - 60_000).toISOString();
  const activeEnd = new Date(now + 60_000).toISOString();
  const saleWindow = `${activeStart}/${activeEnd}`;

  const rows = [
    {
      id: "variant-a",
      item_group_id: "group-1",
      title: "TRX Phone",
      brand: "TRX",
      product_type: "Phone",
      description: "Test product",
      color: "Black",
      size: "256GB",
      price: "MYR 4,000.00",
      sale_price: "MYR 3,500.00",
      sale_price_effective_date: saleWindow,
      availability: "in stock",
      condition: "new",
      image_link: "https://example.com/black.jpg",
      additional_image_link: null,
      link: "https://example.com/product",
    },
    {
      id: "variant-b",
      item_group_id: "group-1",
      title: "TRX Phone",
      brand: "TRX",
      product_type: "Phone",
      description: "Test product",
      color: "Silver",
      size: "512GB",
      price: "MYR 3,200.00",
      sale_price: null,
      sale_price_effective_date: null,
      availability: "in stock",
      condition: "new",
      image_link: "https://example.com/silver.jpg",
      additional_image_link: null,
      link: "https://example.com/product",
    },
  ];

  const result = buildResponse(rows, "variant-a");
  assertEquals(result.length, 1);
  assertEquals(result[0].card.effective_price, "MYR 3,200.00");
  assertEquals(result[0].productdetailpage.variants.length, 2);
  assertEquals(result[0].productdetailpage.selected_variant_id, "variant-a");
});

Deno.test("buildResponse returns null selected variant when id is not in the group", () => {
  const result = buildResponse([
    {
      id: "variant-a",
      item_group_id: "group-1",
      title: "TRX Phone",
      price: 100,
      sale_price: null,
      sale_price_effective_date: null,
    },
  ], "not-a-variant");

  assertEquals(result[0].productdetailpage.selected_variant_id, null);
});

Deno.test("HTTP OPTIONS returns CORS preflight response", async () => {
  const response = await handler(new Request("https://example.com/functions/v1/get-trx-products", {
    method: "OPTIONS",
  }));
  assertEquals(response.status, 204);
  assertEquals(response.headers.get("Access-Control-Allow-Origin"), "*");
  assertEquals(response.headers.get("Access-Control-Allow-Methods"), "GET, OPTIONS");
});

Deno.test("HTTP rejects unsupported methods with the standard error envelope", async () => {
  const response = await handler(new Request("https://example.com/functions/v1/get-trx-products", {
    method: "POST",
  }));
  assertEquals(response.status, 405);
  assertEquals(await response.json(), { success: false, error: "Method not allowed." });
});

Deno.test("HTTP rejects invalid query parameter combinations", async () => {
  const cases = [
    "?id=variant-1",
    "?item_group_id=",
    "?item_group_id=group-1&id=",
    "?item_group_id=group-1&unexpected=x",
    "?item_group_id=group-1&item_group_id=group-2",
    "?item_group_id=group-1&id=variant-1&id=variant-2",
  ];

  for (const query of cases) {
    const response = await handler(new Request(
      `https://example.com/functions/v1/get-trx-products${query}`,
    ));
    assertEquals(response.status, 400, query);
    const body = await response.json();
    assertEquals(body.success, false, query);
    assert(typeof body.error === "string", query);
  }
});

Deno.test("API response contract exposes grouped card and detail variant fields", () => {
  const result = buildResponse([{
    id: "variant-1",
    item_group_id: "group-1",
    title: "TRX Phone",
    brand: "TRX",
    product_type: "Phone",
    description: "Test",
    color: "Black",
    size: "256GB",
    price: 100,
    sale_price: null,
    sale_price_effective_date: null,
    availability: "in stock",
    condition: "new",
    image_link: "https://example.com/phone.jpg",
    additional_image_link: null,
    link: "https://example.com/product",
  }], "variant-1");

  assertEquals(Object.keys(result[0].card).sort(), [
    "availability", "brand", "condition", "effective_price", "image_link",
    "item_group_id", "price", "product_type", "sale_price",
    "sale_price_effective_date", "title",
  ].sort());
  assertEquals(result[0].productdetailpage.item_group_id, "group-1");
  assertEquals(result[0].productdetailpage.selected_variant_id, "variant-1");
  assertEquals(Object.keys(result[0].productdetailpage.variants[0]).sort(), [
    "additional_image_link", "availability", "color", "condition",
    "effective_price", "id", "image_link", "link", "price",
    "sale_price", "sale_price_effective_date", "size",
  ].sort());
});

Deno.test("API v1 envelope reports version, count, and empty catalog correctly", () => {
  assertEquals(buildApiResponse([]), {
    success: true,
    version: "v1",
    count: 0,
    data: [],
  });
});
