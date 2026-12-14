ALTER TABLE inventory
  ADD COLUMN IF NOT EXISTS "image_url_3" text,
  ADD COLUMN IF NOT EXISTS "thumbnail_url_3" text,
  ADD COLUMN IF NOT EXISTS "image_url_4" text,
  ADD COLUMN IF NOT EXISTS "thumbnail_url_4" text,
  ADD COLUMN IF NOT EXISTS "image_url_5" text,
  ADD COLUMN IF NOT EXISTS "thumbnail_url_5" text;
