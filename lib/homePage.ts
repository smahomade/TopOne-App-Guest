import { supabase } from './supabase';

// The words and photos on the customer app's Home page that staff can change,
// from their own Home page. Each is kept under its own name in app_settings, and
// the original is used until one is set. The customer and staff apps have the
// same copy of this file, so staff see exactly what customers will.

export type HomePage = {
  // The photos staff chose for the row at the bottom, in order. None: the newest.
  lookIds: string[];
  looksTitle: string;
  // The line under the offers' heading. Staff can leave it empty, for no line.
  offersText: string;
  offersTitle: string;
};

export type LookPhoto = {
  // The day it was added, such as "2026-12-24"
  addedOn: string;
  id: string;
  imageUrl: string;
};

export const HOME_SETTING_KEYS: Record<keyof HomePage, string> = {
  lookIds: 'home_looks_photos',
  looksTitle: 'home_looks_title',
  offersText: 'home_offers_text',
  offersTitle: 'home_offers_title',
};

export const ORIGINAL_HOME_PAGE: HomePage = {
  lookIds: [],
  looksTitle: 'Latest looks',
  offersText: 'Browse the latest updates from the salon.',
  offersTitle: "What's on",
};

const NEWEST_LOOKS = 10;

export async function fetchHomePage(): Promise<HomePage> {
  const { data, error } = await supabase
    .from('app_settings')
    .select('key, value')
    .in('key', Object.values(HOME_SETTING_KEYS));

  if (error) {
    throw error;
  }

  const getSaved = (name: keyof HomePage): string | undefined =>
    data.find(({ key }) => key === HOME_SETTING_KEYS[name])?.value?.trim();

  return {
    lookIds: (getSaved('lookIds') ?? '').split(',').filter(Boolean),
    looksTitle: getSaved('looksTitle') || ORIGINAL_HOME_PAGE.looksTitle,
    offersText: getSaved('offersText') ?? ORIGINAL_HOME_PAGE.offersText,
    offersTitle: getSaved('offersTitle') || ORIGINAL_HOME_PAGE.offersTitle,
  };
}

/** The newest photos, from ones in the Collection page's order. */
function getNewestLooks<Photo extends LookPhoto>(photos: Photo[]): Photo[] {
  const looks = new Set<string>();

  return [...photos]
    // Photos added on the same day stay in the Collection page's order.
    .sort((leftPhoto, rightPhoto) => rightPhoto.addedOn.localeCompare(leftPhoto.addedOn))
    // The website's photos of one person from several sides have nearly the same
    // name, as in "Short-Bob-model.jpg" and "Short-bob-modell-2.jpg", and one of
    // each is enough here. Photos staff add are named after the time instead.
    .filter(({ imageUrl }) => {
      const fileName = imageUrl.split('/').pop() ?? '';
      const look = /\d{4}/.test(fileName) ? fileName : fileName.toLowerCase().replace(/[^a-z]/g, '').slice(0, 12);
      const isNew = !looks.has(look);
      looks.add(look);

      return isNew;
    })
    .slice(0, NEWEST_LOOKS);
}

/** The photos staff chose that are still in the collection, in their order. */
export function getChosenLooks<Photo extends LookPhoto>(photos: Photo[], lookIds: string[]): Photo[] {
  return lookIds.flatMap((id) => photos.find((photo) => photo.id === id) ?? []);
}

/** The row of photos at the bottom of Home. */
export function getLooks<Photo extends LookPhoto>(photos: Photo[], lookIds: string[]): Photo[] {
  const chosen = getChosenLooks(photos, lookIds);

  return chosen.length > 0 ? chosen : getNewestLooks(photos);
}
