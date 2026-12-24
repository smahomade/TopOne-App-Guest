// How a collection's photo sits in its banner. The customer and staff apps have
// the same copy of this file, so customers see exactly what staff set.
export type Cover = {
  // 1 fills the banner. Higher is closer; lower shows more of the photo.
  zoom: number;
  // Which part shows: 0 is the photo's left or top, 0.5 the middle, 1 its right
  // or bottom.
  x: number;
  y: number;
};

export type Size = { width: number; height: number };

export const CENTRED: Cover = { zoom: 1, x: 0.5, y: 0.5 };

export function placeCover(photo: Size, banner: Size, { zoom, x, y }: Cover) {
  'worklet';
  const toFill = Math.max(banner.width / photo.width, banner.height / photo.height);
  // Never shorter than the banner: only its sides can be left over, for PhotoSides.
  const scale = Math.max(toFill * zoom, banner.height / photo.height);
  const width = photo.width * scale;
  const height = photo.height * scale;
  return { width, height, left: (banner.width - width) * x, top: (banner.height - height) * y };
}
