import { getInventoryPhotoIndex, getInventoryPhotos } from "@/utils/inventoryPhotos";

describe("inventory photo slots", () => {
  it("keeps available photos in slot order and uses thumbnail-only slots", () => {
    const photos = getInventoryPhotos({
      imageUrl: "photo-1",
      imageUrl3: "photo-3",
      thumbnailUrl3: "thumb-3",
      imageUrl5: "photo-5",
    });

    expect(photos).toEqual([
      { slot: 1, uri: "photo-1", previewUri: "photo-1" },
      { slot: 3, uri: "photo-3", previewUri: "thumb-3" },
      { slot: 5, uri: "photo-5", previewUri: "photo-5" },
    ]);
  });

  it("maps a sparse slot to its filtered gallery index", () => {
    const photos = getInventoryPhotos({
      imageUrl: "photo-1",
      imageUrl3: "photo-3",
      imageUrl5: "photo-5",
    });

    expect(getInventoryPhotoIndex(photos, 3)).toBe(1);
    expect(getInventoryPhotoIndex(photos, 5)).toBe(2);
  });
});
