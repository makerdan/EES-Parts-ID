export interface InventoryPhotoSource {
  imageUrl?: string | null;
  thumbnailUrl?: string | null;
  imageUrl2?: string | null;
  thumbnailUrl2?: string | null;
  imageUrl3?: string | null;
  thumbnailUrl3?: string | null;
  imageUrl4?: string | null;
  thumbnailUrl4?: string | null;
  imageUrl5?: string | null;
  thumbnailUrl5?: string | null;
}

export interface InventoryPhoto {
  slot: number;
  uri: string;
  previewUri: string;
}

export function getInventoryPhotos(item: InventoryPhotoSource): Array<InventoryPhoto> {
  const slots = [
    { slot: 1, imageUrl: item.imageUrl, thumbnailUrl: item.thumbnailUrl },
    { slot: 2, imageUrl: item.imageUrl2, thumbnailUrl: item.thumbnailUrl2 },
    { slot: 3, imageUrl: item.imageUrl3, thumbnailUrl: item.thumbnailUrl3 },
    { slot: 4, imageUrl: item.imageUrl4, thumbnailUrl: item.thumbnailUrl4 },
    { slot: 5, imageUrl: item.imageUrl5, thumbnailUrl: item.thumbnailUrl5 },
  ];

  return slots.flatMap(({ slot, imageUrl, thumbnailUrl }) => {
    const uri = imageUrl ?? thumbnailUrl;
    const previewUri = thumbnailUrl ?? imageUrl;
    return uri && previewUri ? [{ slot, uri, previewUri }] : [];
  });
}

export function getInventoryPhotoLabel(slot: number): string {
  if (slot === 1) return "Box / Label";
  if (slot === 2) return "Detail / Wire Frame";
  return `Photo ${slot}`;
}

export function getInventoryPhotoIndex(photos: Array<InventoryPhoto>, slot: number): number {
  return photos.findIndex((photo) => photo.slot === slot);
}
