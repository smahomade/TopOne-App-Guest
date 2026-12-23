import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from './supabase';

// Booking requests the salon hasn't received yet. They're kept on the phone so
// they survive signing in (and signing up plus email confirmation), a lost
// connection, and the app being closed.

const STORAGE_KEY = 'pendingBookingRequest';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type PendingBooking = {
	bookingKey: string;
	bookingServices: string;
	bookingDates: string;
};

type SavedBooking = PendingBooking & {
	// The customer it's for. A guest's has none, and goes to whoever signs in next.
	owner?: string;
	savedAt: number;
};

// Requests that are being sent or have been sent, and who the others are for.
// Kept outside the Messages screen because signing in can leave two copies of
// it open at once (the one under the sign-in screen and the one sign-in opens).
// Each copy would otherwise send the same request, or keep it and send it again
// for the next person who signs in on this phone.
const claimedKeys = new Set<string>();
const ownersByKey = new Map<string, string>();

export function claimBooking(bookingKey: string): void {
	claimedKeys.add(bookingKey);
}

/** Lets a request that couldn't be sent be tried again. */
export function unclaimBooking(bookingKey: string): void {
	claimedKeys.delete(bookingKey);
}

export function isBookingClaimed(bookingKey: string): boolean {
	return claimedKeys.has(bookingKey);
}

/** Whether a request is still to be sent, and is this customer's to send. */
export function canSendBooking(bookingKey: string, userId: string): boolean {
	return !claimedKeys.has(bookingKey) && (ownersByKey.get(bookingKey) ?? userId) === userId;
}

async function readSavedBookings(): Promise<SavedBooking[]> {
	try {
		const saved: unknown = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) ?? '[]');

		return (Array.isArray(saved) ? saved : []).filter(
			(booking) =>
				typeof booking?.bookingKey === 'string' &&
				typeof booking.bookingServices === 'string' &&
				typeof booking.bookingDates === 'string' &&
				typeof booking.savedAt === 'number' &&
				Date.now() - booking.savedAt <= MAX_AGE_MS
		);
	} catch {
		return [];
	}
}

/** Keeps a request until it's sent. `owner` is the signed-in customer it's for. */
export async function savePendingBooking(booking: PendingBooking, owner?: string): Promise<void> {
	if (owner) {
		ownersByKey.set(booking.bookingKey, owner);
	}

	const saved = await readSavedBookings();
	const next: SavedBooking = {
		...booking,
		owner: ownersByKey.get(booking.bookingKey),
		savedAt: saved.find(({ bookingKey }) => bookingKey === booking.bookingKey)?.savedAt ?? Date.now(),
	};
	const others = saved.filter(
		(other) =>
			other.bookingKey !== next.bookingKey &&
			// The same request made again, because the first one hadn't gone, replaces it.
			(other.bookingServices !== next.bookingServices ||
				other.bookingDates !== next.bookingDates ||
				other.owner !== next.owner)
	);

	await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify([...others, next]));
}

/** Called once the salon has a request, or it can't ever be sent. */
export async function clearPendingBooking(bookingKey: string): Promise<void> {
	const others = (await readSavedBookings()).filter((other) => other.bookingKey !== bookingKey);

	await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(others));
}

async function readPendingBooking(): Promise<PendingBooking | null> {
	const waiting = (await readSavedBookings()).filter(({ bookingKey }) => !claimedKeys.has(bookingKey));

	if (waiting.length === 0) {
		return null;
	}

	const {
		data: { session },
	} = await supabase.auth.getSession();
	const found = waiting.find(({ owner }) => !owner || owner === session?.user.id);

	if (!found) {
		return null;
	}

	if (found.owner) {
		ownersByKey.set(found.bookingKey, found.owner);
	}

	return {
		bookingKey: found.bookingKey,
		bookingServices: found.bookingServices,
		bookingDates: found.bookingDates,
	};
}

/** Whether a request is waiting for whoever is signed in, or a guest's if nobody is. */
export async function hasPendingBooking(): Promise<boolean> {
	return (await readPendingBooking()) !== null;
}

// The Messages tab picks up a saved request as soon as a session appears. A Google
// sign-in still has to fill in the customer's name and phone number after
// that, so it holds the request until the profile is done. The hold is only in
// memory: if the app is closed half-way, the app asks for the phone number when
// it next opens (hooks/useRequirePhoneNumber.ts), and the add-phone screen
// sends the request once the number is saved.
let isHeld = false;

export function holdPendingBooking(): void {
	isHeld = true;
}

export function releasePendingBooking(): void {
	isHeld = false;
}

/**
 * Returns the request to send next. It stays saved until the salon has it
 * (clearPendingBooking), so it isn't lost if the sending fails.
 */
export async function findPendingBooking(): Promise<PendingBooking | null> {
	return isHeld ? null : readPendingBooking();
}
