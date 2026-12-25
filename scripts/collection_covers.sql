-- Lets staff choose which photo is a collection's cover, and how it sits in its
-- banner. The apps read these in lib/cover.ts. All three are empty on every photo
-- except the covers staff have set; without one, a collection's first photo fills
-- the banner from its middle, as before.
--
-- Applied to the live project as the `collection_covers` migration on
-- 24 December 2026.
alter table public.collections
  -- 1 fills the banner. Higher is closer; lower shows more of the photo.
  add column if not exists cover_zoom real
    check (cover_zoom between 0.1 and 3),
  -- Which part shows: 0 is the photo's left or top, 0.5 the middle, 1 its right
  -- or bottom.
  add column if not exists cover_x real
    check (cover_x between 0 and 1),
  add column if not exists cover_y real
    check (cover_y between 0 and 1);
