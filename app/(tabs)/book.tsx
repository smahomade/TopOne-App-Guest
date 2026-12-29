import { ActivityIndicator, Alert, Animated, AppState, BackHandler, Easing, FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams, useNavigation } from 'expo-router';
import type { User } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';

import BookingRequestCard from '@/components/BookingRequestCard';
import CustomButton from '@/components/CustomButton';
import LoadProblem from '@/components/LoadProblem';
import NewMessageWait from '@/components/NewMessageWait';
import TextLink from '@/components/TextLink';
import { useRealtimeQuery } from '@/hooks/useRealtimeQuery';
import { useSession } from '@/hooks/useSession';
import { refreshUnreadCount } from '@/hooks/useUnreadCount';
import { fetchLocations } from '@/lib/adminContent';
import { getErrorText } from '@/lib/errors';
import { formatMoney } from '@/lib/offers';
import {
	canSendBooking,
	claimBooking,
	clearPendingBooking,
	findPendingBooking,
	hasPendingBooking,
	isBookingClaimed,
	savePendingBooking,
	unclaimBooking,
	type PendingBooking,
} from '@/lib/pendingBooking';
import { askForNotifications, onArrival, setConversationOnScreen } from '@/lib/phoneNotifications';
import { supabase } from '@/lib/supabase';

type Row = Record<string, unknown>;

type MessageItem = {
	body: string;
	conversationId: string | null;
	createdAt: string | null;
	id: string;
	isRead: boolean;
	senderLabel: string;
	senderRole: 'admin' | 'client' | 'unknown';
};

type MessageQueryResult = {
	conversationClosedById: Record<string, boolean>;
	messages: MessageItem[];
	// Whose messages these are, or null before any have loaded.
	ownerId: string | null;
};

type BookingSection = {
	bookingCustomerName: string | null;
	bookingPreferredDatesSummary: string | null;
	bookingServicesSummary: string | null;
	id: string;
	lastMessageAt: string | null;
	messages: MessageItem[];
	preview: string;
	title: string;
	type: 'booking' | 'general';
};

type BookingSelection = {
	// The offer the price includes, like "50% off (new client)"
	offer?: string;
	price: number;
	role: string;
	service: string;
	serviceCategory: string;
};

const MESSAGE_TABLES = ['messages'];
// Reload on new messages, and when the salon closes or reopens a conversation.
// conversation_metadata must stay in Supabase's live updates (see
// scripts/closed_conversations.sql); if it's taken out, the server refuses
// this whole subscription and new messages stop arriving live too.
const LIVE_TABLES = [...MESSAGE_TABLES, 'conversation_metadata'];
const NO_MESSAGES: MessageQueryResult = { conversationClosedById: {}, messages: [], ownerId: null };
const MESSAGE_BODY_KEYS = ['content'];
const BOOKING_REQUEST_PREFIX = '[BOOKING_REQUEST]';
const SAVED_LOCATION_KEY = 'topone.currentLocationId';
// Minimum wait between starting brand-new general enquiries, to curb spam.
const GENERAL_ENQUIRY_COOLDOWN_MS = 10 * 60 * 1000;
const LAST_GENERAL_ENQUIRY_KEY = 'topone.lastGeneralEnquiryAt';

function generateUuid() {
	return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
		const randomValue = Math.floor(Math.random() * 16);
		const nextValue = character === 'x' ? randomValue : (randomValue & 0x3) | 0x8;

		return nextValue.toString(16);
	});
}

function getParam(value: string | string[] | undefined): string | undefined {
	return Array.isArray(value) ? value[0] : value;
}

function getString(row: Row, keys: string[]): string | null {
	for (const key of keys) {
		const value = row[key];

		if (typeof value === 'string' && value.trim().length > 0) {
			return value.trim();
		}
	}

	return null;
}

function getBoolean(row: Row, keys: string[], defaultValue = false): boolean {
	for (const key of keys) {
		const value = row[key];

		if (typeof value === 'boolean') {
			return value;
		}

		if (typeof value === 'string') {
			const normalizedValue = value.trim().toLowerCase();

			if (normalizedValue === 'true') {
				return true;
			}

			if (normalizedValue === 'false') {
				return false;
			}
		}
	}

	return defaultValue;
}

function getIdentifier(row: Row): string {
	const rawIdentifier = row.id ?? row.uuid ?? row.message_id ?? row.messageId;

	if (typeof rawIdentifier === 'string' && rawIdentifier.trim().length > 0) {
		return rawIdentifier;
	}

	if (typeof rawIdentifier === 'number') {
		return rawIdentifier.toString();
	}

	return Math.random().toString(36).slice(2);
}

function getSenderRole(row: Row, userId: string): 'admin' | 'client' | 'unknown' {
	if (getBoolean(row, ['sender_is_admin', 'senderIsAdmin'], false)) {
		return 'admin';
	}

	const senderId = getString(row, ['user_id', 'userId']);

	if (senderId && senderId === userId) {
		return 'client';
	}

	return 'unknown';
}

function getMessageLocationId(row: Row, body: string, conversationId: string | null): string | null {
	const directLocationId = getString(row, ['location_id', 'locationId', 'salon_id', 'salonId', 'branch_id', 'branchId']);

	if (directLocationId) {
		return directLocationId;
	}

	const bodyLocationMatch = body.match(/^\[LOC:([^\]]+)\]\s*/);

	return bodyLocationMatch?.[1] ?? null;
}

function mapMessages(rows: Row[], userId: string, activeLocationId: string | null): MessageItem[] {
	return rows
		.map((row) => {
			const body = getString(row, MESSAGE_BODY_KEYS);

			if (!body) {
				return null;
			}

			const senderRole = getSenderRole(row, userId);
			const conversationId = getString(row, ['conversation_id', 'conversationId']) ?? getConversationId(body);
			const messageLocationId = getMessageLocationId(row, body, conversationId);

			if (activeLocationId && messageLocationId !== activeLocationId) {
				return null;
			}

			return {
				body: stripLocationPrefix(body),
				conversationId,
				createdAt: getString(row, ['created_at', 'createdAt', 'sent_at', 'sentAt', 'timestamp']),
				id: getIdentifier(row),
				isRead: getBoolean(row, ['is_read', 'isRead'], false),
				senderLabel:
					(senderRole === 'client' ? 'You' : senderRole === 'admin' ? 'Admin' : 'Team'),
				senderRole,
			};
		})
		.filter((item): item is MessageItem => item !== null)
		.sort((leftMessage, rightMessage) => {
			const leftTime = leftMessage.createdAt ? new Date(leftMessage.createdAt).getTime() : 0;
			const rightTime = rightMessage.createdAt ? new Date(rightMessage.createdAt).getTime() : 0;

			return leftTime - rightTime;
		});
}

async function fetchMessagesForUser(userId: string, activeLocationId: string | null): Promise<MessageQueryResult> {
	const { data, error } = await supabase
		.from('messages')
		.select('id, user_id, sender_is_admin, content, is_read, created_at, conversation_id, location_id')
		.eq('user_id', userId)
		.order('created_at', { ascending: true });

	if (error) {
		throw error;
	}

	const messages = mapMessages((data as Row[]) ?? [], userId, activeLocationId);
	const conversationIds = [...new Set(messages
		.map((message) => message.conversationId)
		.filter((conversationId): conversationId is string => Boolean(conversationId)))];
	const conversationClosedById: Record<string, boolean> = {};

	if (conversationIds.length > 0) {
		const { data: conversationMetadata, error: metadataError } = await supabase
			.from('conversation_metadata')
			.select('conversation_id, closed_at')
			.in('conversation_id', conversationIds)
			.not('closed_at', 'is', null);

		if (!metadataError) {
			for (const row of ((conversationMetadata as Row[]) ?? [])) {
				const conversationId = getString(row, ['conversation_id', 'conversationId']);
				const closedAt = getString(row, ['closed_at', 'closedAt']);

				if (conversationId && closedAt) {
					conversationClosedById[conversationId] = true;
				}
			}
		}
	}

	return { conversationClosedById, messages, ownerId: userId };
}

async function resolveValidLocationId(candidateLocationId: string | null): Promise<string | null> {
	const { data, error } = await supabase
		.from('locations')
		.select('id')
		.order('sort_order', { ascending: true });

	if (error) {
		// If locations cannot be read due policy/network issues, keep the saved value.
		return candidateLocationId;
	}

	const locationIds = ((data as Row[]) ?? [])
		.map((row) => getString(row, ['id']))
		.filter((id): id is string => Boolean(id));

	if (locationIds.length === 0 || (candidateLocationId && locationIds.includes(candidateLocationId))) {
		return candidateLocationId;
	}

	return locationIds[0];
}

async function fetchLocationNameById(locationId: string | null): Promise<string | null> {
	if (!locationId) {
		return null;
	}

	const { data, error } = await supabase
		.from('locations')
		.select('name')
		.eq('id', locationId)
		.single();

	if (error) {
		return null;
	}

	return getString((data as Row) ?? {}, ['name']);
}

/** Whether the salon already has this request: it may have arrived with only the answer lost on the way back. */
async function isBookingSent(bookingKey: string): Promise<boolean> {
	const { data, error } = await supabase.from('messages').select('id').eq('id', bookingKey).maybeSingle();

	if (error) {
		throw error;
	}

	return data !== null;
}

/**
 * When this customer can start another general enquiry, or null if they can now.
 * A time in the future means the phone's clock was changed, so it doesn't count.
 */
async function fetchEnquiryWaitEnd(userId: string): Promise<number | null> {
	try {
		const lastSentAt = Number(await AsyncStorage.getItem(`${LAST_GENERAL_ENQUIRY_KEY}:${userId}`));
		const waitEndsAt = lastSentAt + GENERAL_ENQUIRY_COOLDOWN_MS;

		return lastSentAt <= Date.now() && waitEndsAt > Date.now() ? waitEndsAt : null;
	} catch {
		return null;
	}
}

/** Whether the salon has closed this conversation, or null if we couldn't check. */
async function fetchConversationClosed(conversationId: string): Promise<boolean | null> {
	const { data, error } = await supabase
		.from('conversation_metadata')
		.select('closed_at')
		.eq('conversation_id', conversationId)
		.maybeSingle();

	if (error) {
		return null;
	}

	return Boolean(data?.closed_at);
}

/** The name to put on a booking request, and whether the salon has a number to ring. */
async function fetchBookingContact(user: User): Promise<{ hasPhone: boolean; name: string }> {
	const { data, error } = await supabase
		.from('profiles')
		.select('first_name, last_name, username, phone_number')
		.eq('id', user.id)
		.maybeSingle();

	if (error) {
		throw new Error(error.message);
	}

	const fullName = [data?.first_name, data?.last_name]
		.map((part) => part?.trim())
		.filter(Boolean)
		.join(' ');

	return {
		hasPhone: Boolean(data?.phone_number?.trim()),
		name: normalizeCustomerName(fullName || data?.username?.trim() || user.email?.split('@')[0] || ''),
	};
}

/** `messageId` is for a message that may be tried again: the database takes each id once, so it can't arrive twice. */
async function sendMessageToAdmins(userId: string, messageText: string, conversationId?: string | null, locationId?: string | null, messageId?: string) {
	const payload: {
		content: string;
		conversation_id?: string;
		id?: string;
		is_read: boolean;
		location_id?: string;
		sender_is_admin: boolean;
		user_id: string;
	} = {
		content: messageText,
		is_read: false,
		sender_is_admin: false,
		user_id: userId,
	};

	if (conversationId) {
		payload.conversation_id = conversationId;
	}

	if (locationId) {
		payload.location_id = locationId;
	}

	if (messageId) {
		payload.id = messageId;
	}

	let lastErrorMessage: string | null = null;

	for (const table of MESSAGE_TABLES) {
		const { error: probeError } = await supabase.from(table).select('id').limit(1);

		if (probeError) {
			lastErrorMessage = probeError.message;
			continue;
		}

		const { error } = await supabase.from(table).insert(payload);

		// 23505: this id is already there, so an earlier try did arrive.
		if (!error || (messageId && error.code === '23505')) {
			return table;
		}

		if (error.message.includes('messages_location_id_fkey')) {
			throw new Error('Your selected salon is no longer valid. Please choose your location again and retry.');
		}

		// Refused by the database's access rules: the conversation was closed.
		if (error.code === '42501') {
			throw new Error('This conversation has been closed by the salon. Start a new conversation for a new request.');
		}

		lastErrorMessage = error.message;
	}

	throw new Error(lastErrorMessage ?? 'Unable to send message to the messages table.');
}

function formatTimestamp(value: string | null) {
	if (!value) {
		return 'Just now';
	}

	const parsedDate = new Date(value);

	if (Number.isNaN(parsedDate.getTime())) {
		return 'Just now';
	}

	return parsedDate.toLocaleString([], {
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit',
		month: 'short',
	});
}

function escapeRegExp(value: string) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeCustomerName(value: string) {
	return value.trim().length > 0 ? value.trim() : 'Customer';
}

// Values look like "2026-11-20 2:30pm", or "2026-11-20 any time". In English
// whatever the phone's language is, as it's the salon that reads it.
function formatPreferredDateLabel(value: string) {
	const [datePart, ...timeParts] = value.trim().split(' ');
	const timeOfDay = timeParts.join(' ');
	const parsedDate = new Date(`${datePart}T00:00:00`);

	if (Number.isNaN(parsedDate.getTime())) {
		return value;
	}

	const weekday = parsedDate.toLocaleDateString('en-GB', { weekday: 'short' });
	const month = parsedDate.toLocaleDateString('en-GB', { month: 'short' });
	const day = parsedDate.getDate();

	return timeOfDay ? `${weekday} ${month} ${day}, ${timeOfDay}` : `${weekday} ${month} ${day}`;
}

function buildBookingRequestMessage(customerName: string, services: BookingSelection[], preferredDates: string[]) {
	const normalizedName = normalizeCustomerName(customerName);
	// A service booked for more than one person comes once per person, and the
	// salon sees it as "2 × Highlights (Colour tech)".
	const peoplePerLine = new Map<string, number>();

	for (const service of services) {
		// The price only goes in with an offer, so the salon can see what the
		// customer was shown: "Eyebrow tint (Beautician) – 50% off (new client), £6.50".
		const offer = service.offer
			? ` – ${[service.offer, service.price > 0 ? formatMoney(service.price) : null].filter(Boolean).join(', ')}`
			: '';
		const line = `${service.service} (${service.role})${offer}`;
		peoplePerLine.set(line, (peoplePerLine.get(line) ?? 0) + 1);
	}

	const summary = [...peoplePerLine]
		.map(([line, people]) => (people > 1 ? `${people} × ${line}${/£[\d.,]+$/.test(line) ? ' each' : ''}` : line))
		.join('\n');
	const preferredDatesSummary = preferredDates.map(formatPreferredDateLabel).join('\n');

	return `${BOOKING_REQUEST_PREFIX} ${normalizedName} would like to book for\n${summary}\n\nPreferred dates:\n${preferredDatesSummary}\n\n(Please ${normalizedName} wait for an admin to respond)`;
}

// "(Creative Director (Cayom))" reads better as "(Creative Director, Cayom)".
function tidyServiceLine(line: string) {
	return line.replace(/\(([^()]+?)\s*\(([^()]+)\)\)/, '($1, $2)');
}

function parseBookingRequest(messageBody: string) {
	const cleanBody = stripBookingPrefix(messageBody);
	const lines = cleanBody.split('\n').map((line) => line.trim());
	const firstLine = lines[0] ?? '';
	const bookingMatch = firstLine.match(/^(.*?)\s+would like to book for\s*(.*)$/i);

	if (!bookingMatch) {
		return {
			customerName: null,
			preferredDatesSummary: null,
			servicesSummary: null,
		};
	}

	const preferredDatesIndex = lines.findIndex((line) => line.toLowerCase() === 'preferred dates:');
	const serviceLines = preferredDatesIndex >= 0
		? lines.slice(1, preferredDatesIndex)
		: lines.slice(1);
	const preferredDateLines = preferredDatesIndex >= 0
		? lines.slice(preferredDatesIndex + 1)
		: [];
	const cleanedServiceLines = serviceLines.filter((line) => line.length > 0 && !line.startsWith('(Please')).map(tidyServiceLine);
	const cleanedPreferredDateLines = preferredDateLines.filter((line) => line.length > 0 && !line.startsWith('(Please'));
	const inlineServicesSummary = tidyServiceLine(bookingMatch[2]?.trim() ?? '') || null;
	const parsedServicesSummary = cleanedServiceLines.length > 0 ? cleanedServiceLines.join('\n') : inlineServicesSummary;

	return {
		customerName: bookingMatch[1]?.trim() || null,
		preferredDatesSummary: cleanedPreferredDateLines.length > 0 ? cleanedPreferredDateLines.join('\n') : null,
		servicesSummary: parsedServicesSummary,
	};
}

function splitBookingLines(value: string | null) {
	if (!value) {
		return [] as string[];
	}

	return value
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line.length > 0);
}

function getConversationId(messageBody: string) {
	const normalizedBody = stripLocationPrefix(messageBody);
	const match = normalizedBody.match(/^\[CONVO:([^\]]+)\]\s*/);

	return match?.[1] ?? null;
}

function getBookingSectionTitle(messageBody: string) {
	const cleanBody = messageBody.replace(/^\[CONVO:[^\]]+\]\s*/, '').replace(`${BOOKING_REQUEST_PREFIX} `, '').trim();
	const firstLine = cleanBody.split('\n')[0] ?? 'Booking Request';
	const titleMatch = firstLine.match(/would like to book for (.+)$/i);

	return titleMatch?.[1]?.trim() || firstLine;
}

function stripBookingPrefix(messageBody: string) {
	const cleanBody = stripLocationPrefix(messageBody).replace(/^\[CONVO:[^\]]+\]\s*/, '').trim();

	if (!cleanBody.startsWith(BOOKING_REQUEST_PREFIX)) {
		return cleanBody;
	}

	return cleanBody.replace(new RegExp(`^${escapeRegExp(BOOKING_REQUEST_PREFIX)}\\s*`), '').trim();
}

function stripLocationPrefix(messageBody: string) {
	return messageBody.replace(/^\[LOC:[^\]]+\]\s*/, '').trim();
}

function groupMessagesIntoSections(messages: MessageItem[]): BookingSection[] {
	const sectionsById = new Map<string, BookingSection>();

	for (const message of messages) {
		const conversationId = message.conversationId ?? getConversationId(message.body) ?? 'general-messages';
		const cleanBody = stripBookingPrefix(message.body);
		const isBookingThread = message.body.includes(BOOKING_REQUEST_PREFIX);
		const existingSection = sectionsById.get(conversationId);

		if (!existingSection) {
			const bookingDetails = isBookingThread ? parseBookingRequest(message.body) : { customerName: null, preferredDatesSummary: null, servicesSummary: null };

			sectionsById.set(conversationId, {
				bookingCustomerName: bookingDetails.customerName,
				bookingPreferredDatesSummary: bookingDetails.preferredDatesSummary,
				bookingServicesSummary: bookingDetails.servicesSummary,
				id: conversationId,
				lastMessageAt: message.createdAt,
				messages: [message],
				preview: bookingDetails.servicesSummary ?? cleanBody,
				title: bookingDetails.customerName ?? (isBookingThread ? getBookingSectionTitle(message.body) : 'General Enquiries'),
				type: isBookingThread ? 'booking' : 'general',
			});
			continue;
		}

		existingSection.messages.push(message);
		existingSection.lastMessageAt = message.createdAt;

		if (isBookingThread) {
			const bookingDetails = parseBookingRequest(message.body);
			existingSection.bookingCustomerName = bookingDetails.customerName;
			existingSection.bookingPreferredDatesSummary = bookingDetails.preferredDatesSummary;
			existingSection.bookingServicesSummary = bookingDetails.servicesSummary;
			existingSection.preview = bookingDetails.servicesSummary ?? cleanBody;
			existingSection.title = bookingDetails.customerName ?? existingSection.title;
		} else {
			existingSection.preview = cleanBody;
		}
	}

	return [...sectionsById.values()].sort((leftSection, rightSection) => {
		const leftTime = leftSection.lastMessageAt ? new Date(leftSection.lastMessageAt).getTime() : 0;
		const rightTime = rightSection.lastMessageAt ? new Date(rightSection.lastMessageAt).getTime() : 0;

		return rightTime - leftTime;
	});
}

const Book = () => {
	const { check: checkSession, session, status: sessionStatus } = useSession();
	const navigation = useNavigation<{ setParams: (params: Partial<Record<keyof PendingBooking, undefined>>) => void }>();
	const [activeLocationId, setActiveLocationId] = useState<string | null>(null);
	const [activeLocationName, setActiveLocationName] = useState<string | null>(null);
	const [hasResolvedSavedLocation, setHasResolvedSavedLocation] = useState(false);
	// What's typed in each conversation's message box, so words meant for one
	// can't be sent in another.
	const [drafts, setDrafts] = useState<Record<string, string>>({});
	// The message being sent. If it's tried again, by the customer or by the
	// phone itself after a lost connection, it keeps its ids and can't arrive twice.
	const outgoingMessageRef = useRef<{ conversationId: string; draftKey: string; messageId: string; text: string } | null>(null);
	const [sending, setSending] = useState(false);
	// When they can start another general enquiry, or null if they can now.
	const [enquiryWaitEndsAt, setEnquiryWaitEndsAt] = useState<number | null>(null);
	// A booking request that couldn't be sent, how often they've pressed "Send
	// it now", and which one they've already been told about.
	const [unsentBookingKey, setUnsentBookingKey] = useState<string | null>(null);
	const [bookingAttempt, setBookingAttempt] = useState(0);
	const warnedBookingKeyRef = useRef<string | null>(null);
	const [hasSavedRequest, setHasSavedRequest] = useState(false);
	// The conversation to show. A new one opens by itself once it has loaded.
	const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
	const flatListRef = useRef<FlatList>(null);
	const searchParams = useLocalSearchParams<{
		bookingDates?: string | string[];
		bookingKey?: string | string[];
		bookingServices?: string | string[];
		conversationId?: string;
		tap?: string;
	}>();

	useFocusEffect(
		useCallback(() => {
			let active = true;

			const loadSavedLocation = async () => {
				try {
					const savedLocationId = await AsyncStorage.getItem(SAVED_LOCATION_KEY);

					// Start with the saved one: checking it needs the internet, and
					// without it that can take a while to fail.
					if (active && savedLocationId) {
						setActiveLocationId(savedLocationId);
						setHasResolvedSavedLocation(true);
					}

					const nextLocationId = await resolveValidLocationId(savedLocationId);

					if (!active) {
						return;
					}

					setActiveLocationId(nextLocationId);

					if (savedLocationId && !nextLocationId) {
						await AsyncStorage.removeItem(SAVED_LOCATION_KEY);
					} else if (nextLocationId && nextLocationId !== savedLocationId) {
						await AsyncStorage.setItem(SAVED_LOCATION_KEY, nextLocationId);
					}
				} catch {
					if (active) {
						setActiveLocationId(null);
					}
				} finally {
					if (active) {
						setHasResolvedSavedLocation(true);
					}
				}
			};

			void loadSavedLocation();

			return () => {
				active = false;
			};
		}, [])
	);

	useEffect(() => {
		setSelectedConversationId(null);
	}, [activeLocationId]);

	useEffect(() => {
		let active = true;

		const loadLocationName = async () => {
			const locationName = await fetchLocationNameById(activeLocationId);

			if (!active) {
				return;
			}

			setActiveLocationName(locationName);
		};

		void loadLocationName();

		return () => {
			active = false;
		};
	}, [activeLocationId]);

	const userId = session?.user?.id ?? null;
	const enabled = Boolean(userId) && hasResolvedSavedLocation;

	// Nothing stays open or half-typed for the next person who signs in.
	useEffect(() => {
		setSelectedConversationId(null);
		setDrafts({});
		outgoingMessageRef.current = null;
		setUnsentBookingKey(null);
	}, [userId]);

	// The wait carries on after the app has been closed and opened again.
	useEffect(() => {
		setEnquiryWaitEndsAt(null);

		if (!userId) {
			return;
		}

		let active = true;

		void fetchEnquiryWaitEnd(userId).then((waitEndsAt) => {
			if (active && waitEndsAt) {
				setEnquiryWaitEndsAt(waitEndsAt);
			}
		});

		return () => {
			active = false;
		};
	}, [userId]);

	const fetchMessages = useCallback(
		() => (userId ? fetchMessagesForUser(userId, activeLocationId) : Promise.resolve(NO_MESSAGES)),
		[activeLocationId, userId]
	);

	const {
		data: messageResult,
		error,
		loading,
		refreshing,
		refetch,
		retry,
	} = useRealtimeQuery({
		fetcher: fetchMessages,
		initialData: NO_MESSAGES,
		tables: LIVE_TABLES,
		enabled,
		reloadKey: `${userId}:${activeLocationId}`,
	});

	// The live link can be down, and a reply to the conversation on the screen
	// doesn't drop down from the top.
	useEffect(() => onArrival(() => void refetch()), [refetch]);

	// Until this customer's own messages load, there are none to show.
	const hasLoaded = userId !== null && messageResult.ownerId === userId;
	const { conversationClosedById, messages } = hasLoaded ? messageResult : NO_MESSAGES;
	const bookingSections = useMemo(() => groupMessagesIntoSections(messages), [messages]);
	const selectedConversation = useMemo(
		() => bookingSections.find((section) => section.id === selectedConversationId) ?? null,
		[bookingSections, selectedConversationId]
	);
	const openConversationId = selectedConversation?.id ?? null;

	// A tapped notification opens its conversation, once the messages have loaded.
	const { conversationId: tappedConversationId, tap } = searchParams;
	const handledTapRef = useRef<string | undefined>(undefined);
	const wantedConversationIdRef = useRef<string | null>(null);

	useEffect(() => {
		if (tap && tap !== handledTapRef.current) {
			handledTapRef.current = tap;
			wantedConversationIdRef.current = tappedConversationId ?? null;
		}

		const wantedId = wantedConversationIdRef.current;

		if (wantedId && bookingSections.some((section) => section.id === wantedId)) {
			wantedConversationIdRef.current = null;
			setSelectedConversationId(wantedId);
		}
	}, [bookingSections, tap, tappedConversationId]);

	const newestFirst = useMemo(() => [...(selectedConversation?.messages ?? [])].reverse(), [selectedConversation]);
	const isSelectedConversationClosed = openConversationId ? Boolean(conversationClosedById[openConversationId]) : false;
	const draftKey = openConversationId ?? 'new';
	const draftMessage = drafts[draftKey] ?? '';
	const setDraftMessage = (text: string) => setDrafts((current) => ({ ...current, [draftKey]: text }));

	// Under the list, the box starts a new general enquiry. Inside a conversation
	// there's nothing to wait for.
	const isWaitingToEnquire = !openConversationId && enquiryWaitEndsAt !== null;
	const isMessageBoxOff = isSelectedConversationClosed || isWaitingToEnquire;
	const isSendOff = isMessageBoxOff || sending || draftMessage.trim().length === 0;

	// The booking request handed over by the Services tab, or one saved earlier.
	const bookingKey = getParam(searchParams.bookingKey);
	const bookingDates = getParam(searchParams.bookingDates);
	const bookingServices = getParam(searchParams.bookingServices);
	const request = useMemo<PendingBooking | null>(
		() => (bookingKey && bookingServices && bookingDates ? { bookingKey, bookingServices, bookingDates } : null),
		[bookingDates, bookingKey, bookingServices]
	);

	const helperText =
		hasResolvedSavedLocation && !activeLocationId && !error
			? 'Select a location to view and send messages for that salon.'
			: "Tell the salon what service you want, which day works for you, and any stylist preference. They'll reply here.";

	// Android's Back button closes the open conversation, like the arrow above it.
	useFocusEffect(
		useCallback(() => {
			if (!openConversationId) {
				return;
			}

			const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
				setSelectedConversationId(null);
				return true;
			});

			return () => subscription.remove();
		}, [openConversationId])
	);

	const resolveAndPersistLocation = useCallback(async (preferredLocationId?: string | null) => {
		const savedLocationId = await AsyncStorage.getItem(SAVED_LOCATION_KEY);
		const nextPreferredLocationId = preferredLocationId ?? activeLocationId ?? savedLocationId;
		const resolvedLocationId = await resolveValidLocationId(nextPreferredLocationId);

		if (resolvedLocationId !== activeLocationId) {
			setActiveLocationId(resolvedLocationId);
		}

		if (resolvedLocationId && savedLocationId !== resolvedLocationId) {
			await AsyncStorage.setItem(SAVED_LOCATION_KEY, resolvedLocationId);
		}

		if (!resolvedLocationId && savedLocationId) {
			await AsyncStorage.removeItem(SAVED_LOCATION_KEY);
		}

		return resolvedLocationId;
	}, [activeLocationId]);

	const forceResetToAvailableLocation = useCallback(async () => {
		const locationResult = await fetchLocations();
		const locations = locationResult.data;

		if (locationResult.sourceTable === null || locations.length === 0) {
			return null;
		}

		const fallbackLocation = locations.find((location) => location.isDefault) ?? locations[0] ?? null;
		const fallbackLocationId = fallbackLocation?.id ?? null;

		if (!fallbackLocationId) {
			return null;
		}

		setActiveLocationId(fallbackLocationId);
		setActiveLocationName(fallbackLocation?.name ?? null);
		await AsyncStorage.setItem(SAVED_LOCATION_KEY, fallbackLocationId);
		await refetch();

		return fallbackLocationId;
	}, [refetch]);

	// Whether the customer can actually see this screen: it's the open tab and
	// the app is in the foreground.
	const isFocused = useIsFocused();
	const [appActive, setAppActive] = useState(AppState.currentState === 'active');

	useEffect(() => {
		const subscription = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));

		return () => subscription.remove();
	}, []);

	// Salon replies in the open conversation have been seen once it's on
	// screen, including ones that arrive while it's open.
	const markedReadIdsRef = useRef(new Set<string>());

	// Only the replies on screen: one that hasn't loaded yet hasn't been seen.
	const markRepliesAsRead = useCallback(
		async (replyIds: string[]) => {
			for (const replyId of replyIds) {
				markedReadIdsRef.current.add(replyId);
			}

			const { error: updateError } = await supabase
				.from('messages')
				.update({ is_read: true })
				.eq('sender_is_admin', true)
				.in('id', replyIds);

			// Tried again the next time the messages load or they come back to
			// this screen, but not straight away, so a failed update can't loop.
			if (updateError) {
				for (const replyId of replyIds) {
					markedReadIdsRef.current.delete(replyId);
				}
				return;
			}

			refreshUnreadCount();
			await refetch();
		},
		[refetch]
	);

	// A reply they're already looking at doesn't need a notification as well. And
	// a tapped one that hasn't opened by the time they go elsewhere shouldn't later.
	useEffect(() => {
		setConversationOnScreen(isFocused ? openConversationId : null);

		if (!isFocused) {
			wantedConversationIdRef.current = null;
		}

		return () => setConversationOnScreen(null);
	}, [isFocused, openConversationId]);

	useEffect(() => {
		if (!selectedConversation || !isFocused || !appActive) {
			return;
		}

		const unseenReplyIds = selectedConversation.messages
			.filter((message) => message.senderRole === 'admin' && !message.isRead && !markedReadIdsRef.current.has(message.id))
			.map((message) => message.id);

		if (unseenReplyIds.length > 0) {
			void markRepliesAsRead(unseenReplyIds);
		}
	}, [appActive, isFocused, markRepliesAsRead, selectedConversation]);

	const sendDraftMessage = useCallback(async () => {
		if (!userId) {
			router.push('/sign-in');
			return;
		}

		const trimmedMessage = draftMessage.trim();

		if (!trimmedMessage) {
			return;
		}

		const isNewGeneralEnquiry = !openConversationId;

		if (isNewGeneralEnquiry) {
			// The box is switched off during the wait, unless they were quicker than
			// the phone was to look it up.
			const waitEndsAt = await fetchEnquiryWaitEnd(userId);

			if (waitEndsAt) {
				setEnquiryWaitEndsAt(waitEndsAt);
				return;
			}
		}

		const targetLocationId = await resolveAndPersistLocation();

		if (!targetLocationId) {
			Alert.alert('Location required', 'Please choose a valid salon location before sending a message.');
			return;
		}

		if (openConversationId) {
			// What's on screen can be out of date (the salon may have just closed
			// it), so ask the database, and only fall back to the screen if offline.
			const isClosed =
				(await fetchConversationClosed(openConversationId)) ??
				Boolean(conversationClosedById[openConversationId]);

			if (isClosed) {
				void refetch();
				Alert.alert('Conversation closed', 'This conversation is closed. Start a new conversation for a new request.');
				return;
			}
		}

		const lastTry = outgoingMessageRef.current;
		const outgoingMessage =
			lastTry?.draftKey === draftKey && lastTry.text === trimmedMessage
				? lastTry
				: { conversationId: openConversationId ?? generateUuid(), draftKey, messageId: generateUuid(), text: trimmedMessage };
		const { conversationId: targetConversationId, messageId } = outgoingMessage;
		outgoingMessageRef.current = outgoingMessage;

		const showNewestMessage = () => flatListRef.current?.scrollToOffset({ offset: 0, animated: true });

		// Anything typed since then stays in the box.
		const clearDraft = () => {
			outgoingMessageRef.current = null;
			setDrafts((current) => (current[draftKey] === draftMessage ? { ...current, [draftKey]: '' } : current));
		};

		const showSentMessage = async () => {
			const sentAt = Date.now();

			if (isNewGeneralEnquiry) {
				// It has been sent, so not being able to save this isn't worth an error.
				await AsyncStorage.setItem(`${LAST_GENERAL_ENQUIRY_KEY}:${userId}`, sentAt.toString()).catch(() => {});
			}

			clearDraft();
			setSelectedConversationId(targetConversationId);
			await refetch();
			showNewestMessage();

			// Not before its conversation is open, or the wait would flash up first.
			if (isNewGeneralEnquiry) {
				setEnquiryWaitEndsAt(sentAt + GENERAL_ENQUIRY_COOLDOWN_MS);
			}
		};

		try {
			setSending(true);
			await sendMessageToAdmins(userId, trimmedMessage, targetConversationId, targetLocationId, messageId);
			await showSentMessage();

			// Now there's a reply to wait for.
			void askForNotifications(userId);
		} catch (sendError) {
			const message = getErrorText(sendError, 'Unable to send message.');

			if (message.includes('selected salon is no longer valid')) {
				Alert.alert(
					'Location updated',
					'This salon was removed. Press OK and we will switch to an available salon and resend your message.',
					[
						{
							text: 'OK',
							onPress: () => {
								void (async () => {
									try {
										setSending(true);
										const recoveredLocationId = await forceResetToAvailableLocation();

										if (!recoveredLocationId) {
											Alert.alert('Location required', 'Please choose a salon location and try again.');
											return;
										}

										await sendMessageToAdmins(userId, trimmedMessage, targetConversationId, recoveredLocationId, messageId);
										await showSentMessage();
									} catch (retryError) {
										Alert.alert('Message not sent', getErrorText(retryError, 'Unable to resend message.'));
									} finally {
										setSending(false);
									}
								})();
							},
						},
					],
					{ cancelable: true }
				);
				return;
			}

			Alert.alert('Message not sent', message);
		} finally {
			setSending(false);
		}
	}, [conversationClosedById, draftKey, draftMessage, forceResetToAvailableLocation, openConversationId, refetch, resolveAndPersistLocation, userId]);

	// The checks above await storage and the network before `sending` is set,
	// so without this a quick double tap sends the message twice.
	const sendInFlightRef = useRef(false);
	const handleSendMessage = useCallback(async () => {
		if (sendInFlightRef.current) {
			return;
		}

		sendInFlightRef.current = true;
		try {
			await sendDraftMessage();
		} finally {
			sendInFlightRef.current = false;
		}
	}, [sendDraftMessage]);

	// Signed out with a booking request: keep it until they've signed in.
	useEffect(() => {
		if (sessionStatus !== 'known' || session || !request || isBookingClaimed(request.bookingKey)) {
			return;
		}

		void savePendingBooking(request);
	}, [request, session, sessionStatus]);

	// So the signed-out page still mentions it after the app has been closed.
	useFocusEffect(
		useCallback(() => {
			if (session) {
				setHasSavedRequest(false);
				return;
			}

			let active = true;

			void hasPendingBooking().then((isSaved) => {
				if (active) {
					setHasSavedRequest(isSaved);
				}
			});

			return () => {
				active = false;
			};
		}, [session])
	);

	// Signed in with a saved request: hand it to the booking effect below.
	useEffect(() => {
		if (!userId || sending || (request && canSendBooking(request.bookingKey, userId))) {
			return;
		}

		let active = true;

		void (async () => {
			const pending = await findPendingBooking();

			if (active && pending) {
				router.replace({ pathname: '/book', params: pending });
			}
		})();

		return () => {
			active = false;
		};
	}, [request, sending, userId]);

	// Once the salon has the request, or the customer has cancelled it.
	const forgetRequest = useCallback(
		async (key: string) => {
			claimBooking(key);
			setUnsentBookingKey(null);
			navigation.setParams({ bookingKey: undefined, bookingServices: undefined, bookingDates: undefined });
			await clearPendingBooking(key);
		},
		[navigation]
	);

	// Who's looking at this screen, or null once they've left it.
	const viewerIdRef = useRef<string | null>(null);

	useEffect(() => {
		viewerIdRef.current = isFocused ? userId : null;

		return () => {
			viewerIdRef.current = null;
		};
	}, [isFocused, userId]);

	// Sends the request, but only while the customer is on this screen. This tab
	// can also be open underneath the sign-in and add-phone screens, where a new
	// customer's name and number aren't saved yet.
	//
	// One that couldn't be sent stays saved. It's tried again whenever their
	// messages load (so when they come back here, or the internet does), and
	// when they press "Send it now".
	useEffect(() => {
		if (!isFocused || !session || !userId || !request || !hasResolvedSavedLocation || !canSendBooking(request.bookingKey, userId)) {
			return;
		}

		let services: BookingSelection[] = [];
		let dates: string[] = [];

		try {
			const rawServices = JSON.parse(request.bookingServices) as BookingSelection[];
			services = Array.isArray(rawServices) ? rawServices : [];
			const rawDates = JSON.parse(request.bookingDates) as string[];
			dates = Array.isArray(rawDates) ? rawDates.filter((value) => typeof value === 'string' && value.trim().length > 0) : [];
		} catch {
			Alert.alert('Booking not created', 'The selected services could not be prepared for the booking message.');
			void forgetRequest(request.bookingKey);
			return;
		}

		if (services.length === 0 || dates.length === 0) {
			void forgetRequest(request.bookingKey);
			return;
		}

		const keepForLater = (owner?: string) => {
			unclaimBooking(request.bookingKey);
			return savePendingBooking(request, owner);
		};

		claimBooking(request.bookingKey);
		setSending(true);

		void (async () => {
			try {
				const contact = await fetchBookingContact(session.user);

				// They left this screen, or signed out, during the wait.
				if (viewerIdRef.current !== userId) {
					await keepForLater();
					return;
				}

				// No number yet. The add-phone screen asks for it, then comes back here
				// with the saved request. The tabs ask too (hooks/useRequirePhoneNumber.ts),
				// but not after signing in on the Profile tab.
				if (!contact.hasPhone) {
					await keepForLater();
					router.replace('/add-phone');
					return;
				}

				// Saved until the salon has it, in case the app is closed half-way.
				await savePendingBooking(request, userId);

				if (!(await isBookingSent(request.bookingKey))) {
					const targetLocationId = await resolveAndPersistLocation();

					if (!targetLocationId) {
						throw new Error('Please choose a salon location first.');
					}

					await sendMessageToAdmins(
						userId,
						buildBookingRequestMessage(contact.name, services, dates),
						request.bookingKey,
						targetLocationId,
						request.bookingKey
					);
				}

				setSelectedConversationId(request.bookingKey);
				await forgetRequest(request.bookingKey);
				await refetch();

				// Now there's a reply to wait for.
				void askForNotifications(userId);
			} catch (sendError) {
				// It's this customer's now, so it's never sent for the next one to sign in.
				await keepForLater(userId);
				setUnsentBookingKey(request.bookingKey);

				if (warnedBookingKeyRef.current !== request.bookingKey) {
					warnedBookingKeyRef.current = request.bookingKey;
					Alert.alert(
						'Booking not sent yet',
						`${getErrorText(sendError, 'Something went wrong.')}\n\nWe've kept your request, so there's no need to start again.`
					);
				}
			} finally {
				setSending(false);
			}
		})();
	}, [bookingAttempt, forgetRequest, hasResolvedSavedLocation, isFocused, messageResult, refetch, request, resolveAndPersistLocation, session, userId]);

	const newestHighlight = useRef(new Animated.Value(0)).current;

	useEffect(() => {
		const loop = Animated.loop(
			Animated.sequence([
				Animated.timing(newestHighlight, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
				Animated.timing(newestHighlight, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
			])
		);

		loop.start();

		return () => loop.stop();
	}, [newestHighlight]);

	const newestBorderColor = newestHighlight.interpolate({
		inputRange: [0, 1],
		outputRange: ['rgba(26, 24, 23, 0.25)', 'rgba(26, 24, 23, 1)'],
	});

	if (!session && sessionStatus !== 'known') {
		return (
			<SafeAreaView edges={['top']} className="flex-1 items-center justify-center bg-cream" style={{ backgroundColor: '#F4F1EC' }}>
				{sessionStatus === 'failed' ? (
					<LoadProblem title="Your messages couldn't be loaded" onRetry={checkSession} />
				) : (
					<ActivityIndicator size="large" color="#1A1817" />
				)}
			</SafeAreaView>
		);
	}

	if (!session) {
		const isRequestWaiting = (request !== null && !isBookingClaimed(request.bookingKey)) || hasSavedRequest;

		return (
			<SafeAreaView edges={['top']} className="flex-1 bg-cream" style={{ backgroundColor: '#F4F1EC' }}>
				<View className="flex-1 px-4 pb-8 pt-3">
					<View className="rounded-3xl border border-line bg-card px-5 py-6">
						<Text className="font-display text-[28px] text-ink">Messages</Text>
						<Text className="mt-3 font-pregular text-sm text-muted">
							{isRequestWaiting
								? "Your booking request is saved. Sign in and we'll send it to the salon."
								: 'Sign in to message the salon, ask for a booking, and receive replies from the salon team.'}
						</Text>
						<CustomButton
							title={isRequestWaiting ? 'Sign In To Send Request' : 'Sign In To Message'}
							handlePress={() => router.push('/sign-in')}
							containerStyles="mt-6"
							textStyles=""
							isLoading={false}
						/>
					</View>
				</View>
			</SafeAreaView>
		);
	}

	return (
		<SafeAreaView edges={['top']} className="flex-1 bg-cream" style={{ backgroundColor: '#F4F1EC' }}>
			<KeyboardAvoidingView
				style={{ flex: 1 }}
				// Android needs this too: the app draws edge to edge, so the phone no
				// longer moves the message box above the keyboard by itself.
				behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
				keyboardVerticalOffset={Platform.OS === 'ios' ? 18 : 0}
			>
				<View className="border-b border-line px-4 pb-3 pt-2">
					{selectedConversation ? (
						<View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="Back"
								onPress={() => setSelectedConversationId(null)}
								hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
								style={{ width: 38, height: 38, borderRadius: 999, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E4DDD3', alignItems: 'center', justifyContent: 'center' }}
							>
								<Text style={{ color: '#1A1817', fontSize: 22, lineHeight: 26, marginLeft: -2 }}>‹</Text>
							</Pressable>
							<View style={{ flex: 1, alignItems: 'center' }}>
								<Text className="font-psemibold text-base text-ink">{activeLocationName ?? 'Top One'}</Text>
								{isSelectedConversationClosed ? (
									<Text className="font-pregular text-[11px] text-[#B3261E]">Conversation closed</Text>
								) : (
									<Text className="font-pregular text-[11px] text-muted">Salon</Text>
								)}
							</View>
							<View style={{ width: 38 }} />
						</View>
					) : (
						<View>
							<Text className="font-pregular text-sm text-muted">Booking Support</Text>
							<Text className="mt-1 font-display text-[28px] text-ink">Messages</Text>
							{/* No use during the wait, and their chats need the room then. */}
							{isWaitingToEnquire ? null : <Text className="mt-2 font-pregular text-sm text-muted">{helperText}</Text>}
						</View>
					)}
					{error && hasLoaded ? <Text className="mt-2 font-pregular text-sm text-[#B3261E]">{error}</Text> : null}
				</View>

				{request && unsentBookingKey === request.bookingKey ? (
					<View className="mx-4 mt-4 rounded-3xl border border-line bg-card px-4 pb-2 pt-4">
						<Text className="font-psemibold text-base text-ink">Your booking request hasn't been sent yet</Text>
						<Text className="mt-1 font-pregular text-sm text-muted">
							We've kept it here, and we'll keep trying while this page is open.
						</Text>
						<CustomButton
							title={sending ? 'Sending...' : 'Send it now'}
							handlePress={() => {
								warnedBookingKeyRef.current = null;
								setBookingAttempt((attempt) => attempt + 1);
							}}
							containerStyles="mt-4"
							isLoading={sending}
						/>
						<View className="items-center">
							<TextLink label="Cancel this request" onPress={() => void forgetRequest(request.bookingKey)} sizeClassName="text-sm" />
						</View>
					</View>
				) : null}

				{selectedConversation ? (
					<FlatList
						ref={flatListRef}
						// Each conversation starts at its own newest message.
						key={selectedConversation.id}
						// Upside down, so the newest message stays in view when the
						// keyboard opens or another one arrives.
						inverted
						data={newestFirst}
						keyExtractor={(item) => item.id}
						// flex-end is the top here: a short conversation starts at the top.
						contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', padding: 16 }}
						renderItem={({ item }) => {
							const isClientMessage = item.senderRole === 'client';
							const bookingDetails = item.body.includes(BOOKING_REQUEST_PREFIX) ? parseBookingRequest(item.body) : null;

							if (bookingDetails?.customerName && bookingDetails.servicesSummary) {
								return (
									<BookingRequestCard
										customerName={bookingDetails.customerName}
										dates={splitBookingLines(bookingDetails.preferredDatesSummary)}
										isWaiting={!isSelectedConversationClosed && !newestFirst.some((message) => message.senderRole === 'admin')}
										sentAt={formatTimestamp(item.createdAt)}
										services={splitBookingLines(bookingDetails.servicesSummary)}
									/>
								);
							}

							return (
								<View className={`mb-3 ${isClientMessage ? 'items-end' : 'items-start'}`}>
									<View
										className={`max-w-[92%] rounded-2xl border-ink px-4 py-3 ${isClientMessage ? 'bg-ink' : 'bg-card'}`}
										style={{ borderWidth: 1.5 }}
									>
										<Text className={`font-psemibold text-xs ${isClientMessage ? 'text-cream' : 'text-ink'}`}>
											{item.senderLabel}
										</Text>
										<Text className={`mt-1 font-pregular text-sm ${isClientMessage ? 'text-cream' : 'text-ink'}`}>
											{stripBookingPrefix(item.body)}
										</Text>
										<Text className={`mt-2 font-pregular text-[11px] ${isClientMessage ? 'text-cream' : 'text-muted'}`}>
											{formatTimestamp(item.createdAt)}
										</Text>
									</View>
								</View>
							);
						}}
					/>
				) : (
					<FlatList
						data={bookingSections}
						keyExtractor={(item) => item.id}
						contentContainerStyle={{ flexGrow: 1, padding: 16 }}
						refreshing={refreshing}
						onRefresh={refetch}
						renderItem={({ item: section, index }) => (
							<Pressable onPress={() => setSelectedConversationId(section.id)} className="mb-4 rounded-3xl border border-line bg-card px-4 py-4">
								{index === 0 && bookingSections.length > 1 ? (
									<Animated.View
										pointerEvents="none"
										style={{ position: 'absolute', top: -1, left: -1, right: -1, bottom: -1, borderRadius: 24, borderWidth: 2, borderColor: newestBorderColor }}
									/>
								) : null}
								<View className="flex-row items-start justify-between gap-4">
									<View className="flex-1">
										<Text className="font-pbold text-lg text-ink">{section.title}</Text>
										<Text className="mt-1 font-pregular text-xs text-muted">
											{section.type === 'booking' ? 'Booking request conversation' : 'General conversation'}
										</Text>
										{conversationClosedById[section.id] ? (
											<Text className="mt-2 font-psemibold text-xs uppercase tracking-wider text-[#B3261E]">Closed conversation</Text>
										) : null}
									</View>
									<View className="items-end">
										<Text className="font-psemibold text-[11px] text-ink">{formatTimestamp(section.lastMessageAt)}</Text>
										{(() => {
											const unreadCount = section.messages.filter((m) => m.senderRole === 'admin' && !m.isRead).length;
											return unreadCount > 0 ? (
												<View style={{ marginTop: 8, minWidth: 22, height: 22, borderRadius: 999, backgroundColor: '#1A1817', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
													<Text style={{ fontFamily: 'DMSans-Bold', fontSize: 11, color: '#F4F1EC' }}>{unreadCount}</Text>
												</View>
											) : (
												<Text className="mt-3 font-pregular text-[11px] text-muted">
													{section.messages.length === 1 ? '1 message' : `${section.messages.length} messages`}
												</Text>
											);
										})()}
									</View>
								</View>
								{section.bookingServicesSummary ? (
									<>
										<Text className="mt-3 font-psemibold text-sm text-ink" numberOfLines={2}>
											{section.bookingServicesSummary}
										</Text>
										{section.bookingPreferredDatesSummary ? (
											<View className="mt-3 rounded-2xl border border-ink/30 bg-ink/10 px-3 py-3">
												<Text className="font-psemibold text-[11px] uppercase tracking-wider text-ink">
													Preferred dates
												</Text>
												<Text className="mt-1 font-psemibold text-sm leading-5 text-ink" numberOfLines={3}>
													{section.bookingPreferredDatesSummary}
												</Text>
											</View>
										) : null}
									</>
								) : (
									<Text className="mt-3 font-pregular text-sm text-muted" numberOfLines={2}>
										{section.preview}
									</Text>
								)}
							</Pressable>
						)}
						ListEmptyComponent={
							!hasLoaded && error && !loading ? (
								<LoadProblem title="Your messages couldn't be loaded" onRetry={retry} />
							) : (
								<View className="flex-1 items-center justify-center rounded-3xl border border-line bg-card px-5 py-8">
									{!hasLoaded || (sending && request) ? (
										<ActivityIndicator size="small" color="#1A1817" />
									) : (
										<>
											<Text className="font-psemibold text-lg text-ink">No conversations yet</Text>
											<Text className="mt-2 text-center font-pregular text-sm text-muted">
												Select services in the Services tab, then book them to create a new conversation here.
											</Text>
										</>
									)}
								</View>
							)
						}
					/>
				)}

		                <View className="border-t border-line px-4 pb-4 pt-3">
                                        {isWaitingToEnquire ? (
                                                <NewMessageWait
                                                        canAddToLast={bookingSections.some((section) => section.type === 'general' && !conversationClosedById[section.id])}
                                                        endsAt={enquiryWaitEndsAt}
                                                        onEnd={() => setEnquiryWaitEndsAt(null)}
                                                />
                                        ) : null}
                                        <View className={`flex-row items-center rounded-full border px-4 ${isWaitingToEnquire ? 'border-[#D5D3CF] bg-[#E3E2DF]' : 'border-line bg-card'}`} style={{ minHeight: 48 }}>
                                                {isMessageBoxOff ? (
                                                        <Text className="flex-1 font-pregular text-sm text-muted" numberOfLines={3}>
                                                                {isSelectedConversationClosed ? 'Conversation closed' : draftMessage || 'Type a message...'}
                                                        </Text>
                                                ) : (
                                                        <TextInput
                                                                value={draftMessage}
                                                                onChangeText={setDraftMessage}
                                                                placeholder="Type a message..."
                                                                placeholderTextColor="#8A8178"
                                                                multiline
                                                                editable={!isSelectedConversationClosed}
                                                                style={{ flex: 1, color: '#1A1817', fontFamily: 'DMSans-Regular', fontSize: 14, paddingVertical: 12, maxHeight: 100, textAlignVertical: 'center' }}
                                                        />
                                                )}
                                                <Pressable
                                                        accessibilityRole="button"
                                                        accessibilityLabel="Send message"
                                                        onPress={handleSendMessage}
                                                        disabled={isSendOff}
                                                        style={{ marginLeft: 8, width: 36, height: 36, borderRadius: 999, backgroundColor: isWaitingToEnquire ? '#D5D3CF' : isSendOff ? '#E4DDD3' : '#1A1817', alignItems: 'center', justifyContent: 'center' }}
                                                >
                                                        <Text style={{ color: isSendOff ? '#8A8178' : '#F4F1EC', fontSize: 18, lineHeight: 22, fontWeight: 'bold' }}>{'>'}</Text>
                                                </Pressable>
                                        </View>
                                </View>
                        </KeyboardAvoidingView>
		</SafeAreaView>
	);
};

export default Book;
