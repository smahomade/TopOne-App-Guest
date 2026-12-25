// Tells phones about new messages.
//
// The database (scripts/phone_notifications.sql) calls this in two cases:
//
//   { "message_id": "…" }  straight after a message is saved. The database says
//                          which phones to tell and what to say; this sends it
//                          through Expo, which hands it to Apple and Google.
//   {}                     every half hour, if anything was sent. Asks Expo what
//                          became of it, and has the database forget the phones
//                          that no longer have the app.
//
// Secrets (Supabase dashboard -> Edge Functions -> Secrets):
//   EXPO_ACCESS_TOKEN   Optional. Only needed if "Enhanced security for push
//                       notifications" is ever switched on in Expo.
//
// Deploy with JWT checking off. The database proves itself with the
// x-notify-token header instead, which it also checks:
//   supabase functions deploy send-phone-notifications --no-verify-jwt

import { createClient } from 'npm:@supabase/supabase-js@2';

type PhoneNotification = {
  body: string;
  conversation_id: string;
  push_token: string;
  title: string;
  unread: number;
};

type Ticket = {
  id: string;
  token: string;
};

// What Expo says about one notification, when it's sent and again later.
type Outcome = {
  details?: { error?: string };
  id?: string;
  message?: string;
  status: 'error' | 'ok';
};

const EXPO_URL = 'https://exp.host/--/api/v2/push';
const EXPO_ACCESS_TOKEN = Deno.env.get('EXPO_ACCESS_TOKEN') ?? '';

// The most Expo takes at once.
const NOTIFICATIONS_PER_REQUEST = 100;
const TICKETS_PER_REQUEST = 300;

// The first try, then one more after each of these.
const RETRY_AFTER_MS = [1000, 3000, 9000];

// The Android category the apps make for these (lib/phoneNotifications.ts).
// Without it on the phone, Android shows nothing.
const ANDROID_CHANNEL = 'messages';

// Projects on the new API keys get SUPABASE_SECRET_KEYS; older ones only
// have the legacy service role key.
function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');

    if (typeof keys.default === 'string' && keys.default.length > 0) {
      return keys.default;
    }
  } catch {
    // Fall back to the legacy key below.
  }

  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', secretKey(), {
  auth: { autoRefreshToken: false, persistSession: false },
});

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  const token = request.headers.get('x-notify-token');

  if (!token) {
    return new Response('Not authorised', { status: 401 });
  }

  const { message_id: messageId } = await request.json().catch(() => ({}));

  return typeof messageId === 'string' ? await tellPhones(token, messageId) : await checkTickets(token);
});

async function tellPhones(token: string, messageId: string): Promise<Response> {
  const { data, error } = await supabase.rpc('phone_notifications_for', { for_message: messageId, notify_token: token });

  if (error) {
    return refused('phone_notifications_for', error);
  }

  const notifications = (data ?? []) as PhoneNotification[];
  const tickets: Ticket[] = [];
  const gone: string[] = [];
  let failed = 0;

  for (const batch of inBatches(notifications, NOTIFICATIONS_PER_REQUEST)) {
    // One answer for each notification, in the same order.
    const outcomes = await askExpo<Outcome[]>('send', batch.map(toExpo));

    if (!Array.isArray(outcomes)) {
      failed += batch.length;
      continue;
    }

    for (const [index, notification] of batch.entries()) {
      const outcome = outcomes[index];

      if (outcome?.status === 'ok' && outcome.id) {
        tickets.push({ id: outcome.id, token: notification.push_token });
      } else {
        failed += 1;
        noteProblem(outcome, notification.push_token, gone);
      }
    }
  }

  if (notifications.length > 0) {
    await record({ gone_tokens: gone, new_tickets: tickets });
  }

  return Response.json({ failed, sent: tickets.length });
}

async function checkTickets(token: string): Promise<Response> {
  const { data, error } = await supabase.rpc('push_tickets_to_check', { notify_token: token });

  if (error) {
    return refused('push_tickets_to_check', error);
  }

  const tickets = (data ?? []) as Ticket[];
  const checked: string[] = [];
  const gone: string[] = [];

  for (const batch of inBatches(tickets, TICKETS_PER_REQUEST)) {
    const outcomes = await askExpo<Record<string, Outcome>>('getReceipts', { ids: batch.map((ticket) => ticket.id) });

    // One that isn't in the answer isn't known yet, so it's asked about again.
    for (const ticket of batch) {
      const outcome = outcomes?.[ticket.id];

      if (!outcome) {
        continue;
      }

      checked.push(ticket.id);

      if (outcome.status !== 'ok') {
        noteProblem(outcome, ticket.token, gone);
      }
    }
  }

  // Also with nothing to report, as it clears the ones too old to ask about.
  await record({ checked_tickets: checked, gone_tokens: gone });

  return Response.json({ checked: checked.length, gone: gone.length });
}

function toExpo(notification: PhoneNotification) {
  return {
    badge: notification.unread,
    body: notification.body,
    channelId: ANDROID_CHANNEL,
    // A newer message in the same conversation takes the older one's place,
    // so ten messages in a row don't fill the screen.
    collapseId: notification.conversation_id,
    data: { conversationId: notification.conversation_id },
    // Android holds anything less back until the phone is next picked up.
    priority: 'high',
    sound: 'default',
    tag: notification.conversation_id,
    title: notification.title,
    to: notification.push_token,
    // Not worth buzzing about any more after a day.
    ttl: 24 * 60 * 60,
  };
}

function noteProblem(outcome: Outcome | undefined, token: string, gone: string[]) {
  // The app was deleted, or notifications were switched off.
  if (outcome?.details?.error === 'DeviceNotRegistered') {
    gone.push(token);
    return;
  }

  // InvalidCredentials means an app's Apple or Google key is missing in Expo.
  console.error(`Notification not delivered: ${outcome?.details?.error ?? ''} ${outcome?.message ?? 'no answer'}`);
}

/** Calls Expo, trying again when it's busy or down. Null when it never worked. */
async function askExpo<Answer>(path: string, body: unknown): Promise<Answer | null> {
  for (let attempt = 0; ; attempt += 1) {
    const problem = await (async (): Promise<{ answer: Answer } | { canRetry: boolean; reason: string }> => {
      try {
        const response = await fetch(`${EXPO_URL}/${path}`, {
          body: JSON.stringify(body),
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            ...(EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${EXPO_ACCESS_TOKEN}` } : {}),
          },
          method: 'POST',
          signal: AbortSignal.timeout(10000),
        });
        const text = await response.text();

        if (response.ok) {
          return { answer: (JSON.parse(text) as { data: Answer }).data };
        }

        return {
          canRetry: response.status === 429 || response.status >= 500,
          reason: `${response.status} ${text.slice(0, 300)}`,
        };
      } catch (error) {
        return { canRetry: true, reason: error instanceof Error ? error.message : String(error) };
      }
    })();

    if ('answer' in problem) {
      return problem.answer;
    }

    if (!problem.canRetry || attempt >= RETRY_AFTER_MS.length) {
      console.error(`Expo ${path} failed: ${problem.reason}`);
      return null;
    }

    await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS[attempt]));
  }
}

async function record(results: { checked_tickets?: string[]; gone_tokens?: string[]; new_tickets?: Ticket[] }) {
  const { error } = await supabase.rpc('record_push_results', results);

  if (error) {
    console.error('record_push_results failed:', error.message);
  }
}

function refused(name: string, error: { code?: string; message: string }): Response {
  if (error.code === '42501') {
    return new Response('Not authorised', { status: 401 });
  }

  console.error(`${name} failed:`, error.message);
  return new Response('Could not read the message', { status: 500 });
}

function inBatches<Item>(items: Item[], size: number): Item[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size)
  );
}
