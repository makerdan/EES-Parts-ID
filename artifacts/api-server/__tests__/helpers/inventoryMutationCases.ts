/** Valid bodies ensure ID tests cannot pass because of unrelated body validation. */
export const inventoryMutationCases = [
  { method: "patch", suffix: "barcodes", body: { barcodes: ["123456789012"] } },
  { method: "patch", suffix: "bins", body: { binLocations: ["ID-GUARD-BIN"] } },
  { method: "patch", suffix: "order", body: { orderPurchase: 10, orderQuantity: 20 } },
  { method: "patch", suffix: "size", body: { size: "ID-GUARD-SIZE" } },
  { method: "patch", suffix: "description", body: { description: "ID guard replacement" } },
  { method: "patch", suffix: "expanded-description", body: { expandedDescription: "ID guard expanded" } },
  { method: "patch", suffix: "enrich", body: {} },
  { method: "patch", suffix: "keywords", body: { keywords: ["ID-GUARD-KEYWORD"] } },
  { method: "patch", suffix: "photo", body: { remove: true, slot: 1 } },
  { method: "patch", suffix: "photo", body: { imageBase64: "aW1hZ2U=", slot: 1 } },
  { method: "patch", suffix: "dimensions", body: { length: 123 } },
  { method: "post", suffix: "expand-description", body: {} },
  { method: "delete", suffix: "", body: {} },
] as const;

export function malformedInventoryIds(id: number): string[] {
  return [
    `${id}junk`,
    `${id}.5`,
    `${id}.0`,
    `+${id}`,
    `-${id}`,
    ` ${id}`,
    `${id} `,
    `${id}\n`,
    `${id}e0`,
    `0x${id.toString(16)}`,
    "0",
    "000",
    "2147483648",
    "9007199254740992",
    "9".repeat(310),
    "NaN",
    "Infinity",
  ];
}
