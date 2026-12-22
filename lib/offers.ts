import { supabase } from '@/lib/supabase';

// An offer on the Home page (a row in `banners`) can also take money off
// services. The columns behind this are in scripts/banner_offers.sql.

// Which services an offer covers. A part left out means "any", so
// { mainCategory: 'Waxing' } is every waxing service.
type OfferTarget = {
  mainCategory: string | null;
  role: string | null;
  service: string | null;
  serviceCategory: string | null;
};

export type Offer = {
  discountPercent: number;
  id: string;
  newClientsOnly: boolean;
  targets: OfferTarget[];
};

export type OfferItem = {
  mainCategory: string;
  role: string;
  service: string;
  serviceCategory: string;
};

type Row = Record<string, unknown>;

function getText(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/** Whether the offer's last day has passed. Offers without one run until they're deleted. */
export function isOfferOver(endsOn: unknown): boolean {
  const lastDay = getText(endsOn);

  if (!lastDay) {
    return false;
  }

  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');

  return lastDay.slice(0, 10) < today;
}

/** The discount in a `banners` row, or null if it's only an announcement. */
export function readOffer(row: Row): Offer | null {
  const id = getText(row.id);
  const discountPercent = Number(row.discount_percent ?? 0);
  const targets = (Array.isArray(row.discount_targets) ? (row.discount_targets as Row[]) : [])
    .map((target) => ({
      mainCategory: getText(target?.main_category),
      role: getText(target?.role),
      service: getText(target?.service),
      serviceCategory: getText(target?.service_category),
    }))
    // A target with nothing filled in would match the whole price list.
    .filter((target) => Object.values(target).some(Boolean));

  if (!id || !(discountPercent > 0 && discountPercent <= 100) || targets.length === 0 || isOfferOver(row.ends_on)) {
    return null;
  }

  return { discountPercent, id, newClientsOnly: row.new_clients_only === true, targets };
}

export async function fetchOffers(locationId: string | null): Promise<Offer[]> {
  let query = supabase.from('banners').select('*');

  if (locationId) {
    query = query.eq('location_id', locationId);
  }

  const { data, error } = await query;

  if (error) {
    throw new Error(error.message);
  }

  return ((data as Row[] | null) ?? []).map(readOffer).filter((offer): offer is Offer => offer !== null);
}

/** The biggest discount for this service. Offers don't add up. */
export function findOffer(offers: Offer[], item: OfferItem, isNewClient: boolean): Offer | null {
  return offers
    .filter((offer) => isNewClient || !offer.newClientsOnly)
    .filter((offer) =>
      offer.targets.some(
        (target) =>
          (!target.mainCategory || target.mainCategory === item.mainCategory) &&
          (!target.serviceCategory || target.serviceCategory === item.serviceCategory) &&
          (!target.service || target.service === item.service) &&
          (!target.role || target.role === item.role)
      )
    )
    .reduce<Offer | null>((best, offer) => (!best || offer.discountPercent > best.discountPercent ? offer : best), null);
}

/** The price after the offer, to the penny. */
export function getOfferPrice(price: number, offer: Offer | null): number {
  return offer ? Math.round(price * (100 - offer.discountPercent)) / 100 : price;
}

/** £1,400 rather than £1400, and £54.50 rather than £54.5. */
export function formatMoney(amount: number): string {
  const [pounds, pence] = amount.toFixed(2).split('.');

  return `£${pounds.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${pence === '00' ? '' : `.${pence}`}`;
}
