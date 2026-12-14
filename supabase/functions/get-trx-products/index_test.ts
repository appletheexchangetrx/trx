import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  buildResponse,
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
