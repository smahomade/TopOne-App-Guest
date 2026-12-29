// A pretend Supabase for the full test, so the tests can sign in, book, chat
// and edit without going near the salon's real data.
//
//   node .maestro/full/pretend-server.js      starts it on http://localhost:54999
//
// - Everyone and everything in it is made up (example.com addresses, 07700 900xxx
//   numbers), and it's all kept in memory. It never contacts anything else.
// - Where the apps rely on it, it answers like the real database: who may read
//   and change which rows, the column types and checks, live updates, photos.
// - The tests steer it through /t/..., at the end of this file.
//
// The customer app and the staff app use the same file: change both together.

const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const zlib = require('zlib');

const PORT = 54999;
const ADDRESS = `http://localhost:${PORT}`;
const startedAt = Date.now();

const log = (...words) => console.log(`${((Date.now() - startedAt) / 1000).toFixed(1).padStart(7)}s  ${words.join(' ')}`);
const now = () => new Date().toISOString();
const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();
const newId = () => crypto.randomUUID();

/** An answer the real database gives when it won't do something. */
class Refused extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

// ------------------------------------------------------------------- tables

// Each column's type. "!" means it can't be empty, and "= …" is what the
// database fills in when it's left out.
const COLUMNS = {
  app_settings: { key: 'text!', value: 'text', updated_at: 'timestamp! = now' },
  banners: {
    id: 'uuid! = new', location_id: 'uuid', title: 'text!', description: 'text', long_description: 'text',
    image_url: 'text!', sort_order: 'integer! = 1', text_align: 'text! = left', created_at: 'timestamp! = now',
    discount_percent: 'smallint', discount_targets: 'json! = []', new_clients_only: 'boolean! = false', ends_on: 'date',
  },
  collections: {
    id: 'uuid! = new', year: 'integer', category: 'text!', title: 'text', subtitle: 'text', image_url: 'text!',
    sort_order: 'integer! = 1', created_at: 'timestamp! = now', show_year: 'boolean = true',
    show_captions: 'boolean! = false', caption: 'text', cover_zoom: 'real', cover_x: 'real', cover_y: 'real',
  },
  conversation_metadata: { conversation_id: 'uuid!', closed_at: 'timestamp' },
  holiday_hours: {
    location_id: 'uuid!', day: 'date!', is_closed: 'boolean! = true', open_time: 'time', close_time: 'time',
    created_at: 'timestamp! = now',
  },
  locations: {
    id: 'uuid! = new', name: 'text!', address_line_1: 'text', address_line_2: 'text', suburb: 'text', city: 'text',
    country: 'text', postcode: 'text', phone: 'text', email: 'text', image_url: 'text', opening_hours: 'text',
    map_url: 'text', description: 'text', sort_order: 'integer! = 1', created_at: 'timestamp! = now',
  },
  messages: {
    id: 'uuid! = new', user_id: 'uuid!', sender_is_admin: 'boolean! = false', content: 'text!',
    is_read: 'boolean! = false', created_at: 'timestamp! = now', conversation_id: 'uuid', location_id: 'uuid',
  },
  opening_times: {
    id: 'uuid! = new', location_id: 'uuid!', day_of_week: 'integer!', open_time: 'time', close_time: 'time',
    is_closed: 'boolean! = false', created_at: 'timestamp = now', updated_at: 'timestamp = now',
  },
  profiles: {
    id: 'uuid!', updated_at: 'timestamp', username: 'text', first_name: 'text', last_name: 'text',
    phone_number: 'text', avatar_url: 'text', admin_code: 'integer',
  },
  services: {
    id: 'uuid! = new', location_id: 'uuid', main_category: 'text', service_category: 'text', service: 'text!',
    role: 'text', price: 'smallint', duration: 'smallint', is_active: 'boolean', sort_order: 'integer',
  },
};

for (const columns of Object.values(COLUMNS)) {
  for (const name of Object.keys(columns)) {
    const [, type, required, start] = /^(\w+)(!?)(?: = (.*))?$/.exec(columns[name]);
    columns[name] = { type, required: required === '!', start };
  }
}

const KEYS = { app_settings: 'key', conversation_metadata: 'conversation_id', holiday_hours: 'location_id,day' };
const keyOf = (table) => KEYS[table] ?? 'id';
const hasSameKey = (table, row, other) => keyOf(table).split(',').every((name) => row[name] === other[name]);

// Everyone can read these; only staff can change them.
const SALON_TABLES = ['app_settings', 'banners', 'collections', 'holiday_hours', 'locations', 'opening_times', 'services'];

function convert(table, name, value) {
  if (value === null || value === undefined) {
    return null;
  }

  const { type } = COLUMNS[table][name];
  const text = String(value);
  const invalid = () => new Refused('22P02', `invalid input syntax for type ${type}: "${text}"`);

  switch (type) {
    case 'boolean':
      if (!/^(true|false|t|f)$/.test(text)) throw invalid();
      return text.startsWith('t');
    case 'date':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw invalid();
      return text;
    case 'integer':
    case 'smallint': {
      if (!/^\s*-?\d+\s*$/.test(text)) throw invalid();
      if (Math.abs(Number(text)) > (type === 'smallint' ? 32767 : 2147483647)) {
        throw new Refused('22003', `value "${text}" is out of range for type ${type}`);
      }
      return Number(text);
    }
    case 'json':
      return value;
    case 'real':
      if (text.trim() === '' || !Number.isFinite(Number(text))) throw invalid();
      return Number(text);
    case 'time': {
      const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text.trim());
      if (!match || Number(match[1]) > 24 || Number(match[2]) > 59) throw invalid();
      return [match[1], match[2], match[3] ?? '00'].map((part) => part.padStart(2, '0')).join(':');
    }
    case 'timestamp':
      if (Number.isNaN(Date.parse(text))) throw invalid();
      return new Date(text).toISOString();
    case 'uuid':
      if (!/^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(text)) throw invalid();
      return text;
    default:
      return text;
  }
}

/** The values sent by the app, each as its column keeps it. */
function readValues(table, values) {
  return Object.fromEntries(
    Object.entries(values).map(([name, value]) => {
      if (!COLUMNS[table][name]) {
        throw new Refused('PGRST204', `Could not find the '${name}' column of '${table}' in the schema cache`);
      }
      return [name, convert(table, name, value)];
    })
  );
}

function check(table, row) {
  for (const [name, { required }] of Object.entries(COLUMNS[table])) {
    if (required && row[name] === null) {
      throw new Refused('23502', `null value in column "${name}" of relation "${table}" violates not-null constraint`);
    }
  }

  const must = (isFine, rule) => {
    if (!isFine) {
      throw new Refused('23514', `new row for relation "${table}" violates check constraint "${table}_${rule}_check"`);
    }
  };

  if (table === 'banners') {
    must(['left', 'center', 'right'].includes(row.text_align), 'text_align');
    must(row.discount_percent === null || (row.discount_percent >= 1 && row.discount_percent <= 100), 'discount_percent');
    must(Array.isArray(row.discount_targets), 'discount_targets');
  } else if (table === 'collections') {
    must(['mens', 'ladies'].includes(row.category), 'category');
    must(row.cover_zoom === null || (row.cover_zoom >= 0.1 && row.cover_zoom <= 3), 'cover_zoom');
    must(row.cover_x === null || (row.cover_x >= 0 && row.cover_x <= 1), 'cover_x');
    must(row.cover_y === null || (row.cover_y >= 0 && row.cover_y <= 1), 'cover_y');
  } else if (table === 'holiday_hours') {
    must(row.is_closed || (row.open_time !== null && row.close_time !== null && row.open_time < row.close_time), 'times');
  } else if (table === 'opening_times') {
    must(row.day_of_week >= 0 && row.day_of_week <= 6, 'day_of_week');
  }

  return row;
}

/** A whole new row, with what the database fills in by itself. */
function makeRow(table, values) {
  const row = {};

  for (const [name, { start, type }] of Object.entries(COLUMNS[table])) {
    if (name in values) row[name] = values[name];
    else if (start === undefined) row[name] = null;
    else if (start === 'new') row[name] = newId();
    else if (start === 'now') row[name] = now();
    else row[name] = convert(table, name, type === 'json' ? JSON.parse(start) : start);
  }

  return check(table, row);
}

// ------------------------------------------------------------------ reading

function matches(row, name, condition) {
  const isOpposite = condition.startsWith('not.');
  const rest = isOpposite ? condition.slice(4) : condition;
  const operator = rest.slice(0, rest.indexOf('.'));
  const wanted = rest.slice(rest.indexOf('.') + 1);
  const value = row[name] === null || row[name] === undefined ? null : String(row[name]);
  const wantedList = () => wanted.replace(/^\(|\)$/g, '').split(',').map((item) => item.replace(/^"|"$/g, ''));
  let isMatch;

  switch (operator) {
    case 'eq': isMatch = value === wanted; break;
    case 'neq': isMatch = value !== null && value !== wanted; break;
    case 'gt': isMatch = value !== null && value > wanted; break;
    case 'gte': isMatch = value !== null && value >= wanted; break;
    case 'lt': isMatch = value !== null && value < wanted; break;
    case 'lte': isMatch = value !== null && value <= wanted; break;
    case 'in': isMatch = value !== null && wantedList().includes(value); break;
    case 'is': isMatch = wanted === 'null' ? value === null : value === wanted; break;
    default: throw new Refused('PGRST100', `The pretend server doesn't know the filter "${operator}"`);
  }

  return isOpposite ? !isMatch : isMatch;
}

const NOT_FILTERS = ['columns', 'limit', 'offset', 'on_conflict', 'order', 'select'];

/** A filter as columns with their conditions, of which one has to fit. */
function readFilter([name, condition]) {
  if (name !== 'or') return [[name, condition]];

  // or=(is_active.is.null,is_active.eq.true)
  return condition.replace(/^\(|\)$/g, '').split(',').map((part) => {
    const dot = part.indexOf('.');
    return [part.slice(0, dot), part.slice(dot + 1)];
  });
}

function findRows(table, url) {
  // One with a dot is about the rows that belong to these: shapeRows does those
  const filters = [...url.searchParams].filter(([name]) => !NOT_FILTERS.includes(name) && !name.includes('.')).map(readFilter);

  for (const [name] of filters.flat()) {
    if (!COLUMNS[table][name]) throw new Refused('42703', `column ${table}.${name} does not exist`);
  }

  return db[table].filter((row) =>
    filters.every((options) => options.some(([name, condition]) => matches(row, name, condition)))
  );
}

/** Sorts, limits and picks columns, the way the app asked. */
function shapeRows(table, rows, url) {
  const order = (url.searchParams.get('order') ?? '').split(',').filter(Boolean).map((part) => {
    const [name, ...words] = part.split('.');
    return { isDescending: words.includes('desc'), name };
  });
  const sorted = [...rows].sort((a, b) => {
    for (const { isDescending, name } of order) {
      if (a[name] === b[name]) continue;
      // Empty ones count as the highest, like in the real database
      const isAfter = a[name] === null || (b[name] !== null && a[name] > b[name]);
      return isAfter !== isDescending ? 1 : -1;
    }
    return 0;
  });
  const from = Number(url.searchParams.get('offset') ?? 0);
  const limited = sorted.slice(from, from + Math.min(Number(url.searchParams.get('limit') ?? 1000), 1000));
  const select = (url.searchParams.get('select') ?? '*').replace(/\s/g, '');

  if (select === '*') {
    return limited;
  }

  // "id,name,opening_times(day_of_week,open_time)": a table's name with columns
  // in brackets brings in the rows that belong to this one
  const parts = select.match(/\w+\([^)]*\)|[^,]+/g) ?? [];

  return limited.map((row) =>
    Object.fromEntries(
      parts.map((part) => {
        const [, inner, innerColumns] = /^(\w+)\((.*)\)$/.exec(part) ?? [];

        if (inner) {
          // "holiday_hours.day=gte.2026-12-25"
          const wanted = [...url.searchParams].filter(([name]) => name.startsWith(`${inner}.`));
          const own = db[inner].filter((other) =>
            other.location_id === row.id && wanted.every(([name, condition]) => matches(other, name.split('.')[1], condition))
          );
          return [inner, own.map((other) => Object.fromEntries(innerColumns.split(',').map((name) => [name, other[name]])))];
        }

        if (!COLUMNS[table][part]) throw new Refused('42703', `column ${table}.${part} does not exist`);
        return [part, row[part]];
      })
    )
  );
}

// ---------------------------------------------------- who may do what (RLS)

let db = {};
let users = {};
let sessions = {};

const userByEmail = (email) => Object.values(users).find((user) => user.email === email);
const profileOf = (userId) => db.profiles.find((profile) => profile.id === userId);
const isStaff = (userId) => Boolean(userId) && (profileOf(userId)?.admin_code ?? null) !== null;
const isInChat = (userId, conversationId) =>
  db.messages.some((message) => message.user_id === userId && message.conversation_id === conversationId);
const isChatClosed = (conversationId) =>
  db.conversation_metadata.some((chat) => chat.conversation_id === conversationId && chat.closed_at !== null);

function canRead(table, row, userId) {
  if (SALON_TABLES.includes(table) || isStaff(userId)) return true;
  if (table === 'messages') return row.user_id === userId;
  if (table === 'profiles') return row.id === userId;
  return isInChat(userId, row.conversation_id);
}

function canAdd(table, row, userId) {
  if (table === 'profiles') return row.id === userId;
  if (isStaff(userId)) return true;
  // Customers write only as themselves, and not in a chat the salon has closed
  return table === 'messages' && row.user_id === userId && !row.sender_is_admin && !isChatClosed(row.conversation_id);
}

function canChange(table, row, userId) {
  if (table === 'profiles') return row.id === userId;
  return isStaff(userId) || (table === 'messages' && row.user_id === userId);
}

// ------------------------------------------------------------- live updates

// A small websocket server that speaks Supabase's live-update messages.
const listeners = new Set();

function frame(text) {
  const data = Buffer.from(text);
  let head;

  if (data.length < 126) {
    head = Buffer.from([0x81, data.length]);
  } else if (data.length < 65536) {
    head = Buffer.from([0x81, 126, data.length >> 8, data.length & 255]);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x81;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(data.length), 2);
  }

  return Buffer.concat([head, data]);
}

function tellListeners(table, type, record) {
  for (const listener of listeners) {
    if (!canRead(table, record, listener.userId)) continue;

    for (const [topic, wanted] of Object.entries(listener.topics)) {
      const ids = wanted
        .filter((item) => item.table === table && ['*', type].includes(item.event ?? '*'))
        .filter((item) => {
          const [, name, value] = /^(\w+)=eq\.(.*)$/.exec(item.filter ?? '') ?? [];
          return !name || String(record[name]) === value;
        })
        .map((item) => item.id);

      if (ids.length === 0) continue;

      const columns = Object.entries(COLUMNS[table]).map(([name, column]) => ({
        name,
        type: { boolean: 'bool', integer: 'int4', smallint: 'int2', timestamp: 'timestamptz' }[column.type] ?? column.type,
      }));
      const payload = {
        data: { columns, commit_timestamp: now(), errors: null, old_record: {}, record, schema: 'public', table, type },
        ids,
      };

      listener.socket.write(
        frame(
          JSON.stringify(
            listener.isShortForm
              ? [null, null, topic, 'postgres_changes', payload]
              : { event: 'postgres_changes', payload, ref: null, topic }
          )
        )
      );
    }
  }
}

function listen(request, socket) {
  if (mode.down || mode.noLive) {
    socket.destroy();
    return;
  }

  const accept = crypto
    .createHash('sha1')
    .update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest('base64');

  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
  );

  const listener = { isShortForm: false, socket, topics: {}, userId: null };
  let waiting = Buffer.alloc(0);

  listeners.add(listener);
  socket.on('close', () => listeners.delete(listener));
  socket.on('error', () => listeners.delete(listener));

  const onMessage = (text) => {
    const parsed = JSON.parse(text);
    listener.isShortForm = Array.isArray(parsed);
    const [joinRef, ref, topic, event, payload] = listener.isShortForm
      ? parsed
      : [parsed.join_ref, parsed.ref, parsed.topic, parsed.event, parsed.payload];
    const answer = (response) => {
      const body = { response, status: 'ok' };
      socket.write(
        frame(
          JSON.stringify(
            listener.isShortForm ? [joinRef, ref, topic, 'phx_reply', body] : { event: 'phx_reply', payload: body, ref, topic }
          )
        )
      );
    };

    if (payload?.access_token) {
      listener.userId = sessions[payload.access_token] ?? null;
    }

    if (isWatching) log('  live', event, topic);

    if (event === 'phx_join') {
      listener.topics[topic] = (payload.config?.postgres_changes ?? []).map((item, index) => ({ ...item, id: index + 1 }));
      answer({ postgres_changes: listener.topics[topic] });
    } else if (event === 'phx_leave') {
      delete listener.topics[topic];
      answer({});
    } else if (event === 'heartbeat') {
      answer({});
    }
  };

  socket.on('data', (data) => {
    waiting = Buffer.concat([waiting, data]);

    while (waiting.length >= 2) {
      const kind = waiting[0] & 15;
      let length = waiting[1] & 127;
      let start = 2;

      if (length === 126) {
        if (waiting.length < 4) return;
        length = waiting.readUInt16BE(2);
        start = 4;
      } else if (length === 127) {
        if (waiting.length < 10) return;
        length = Number(waiting.readBigUInt64BE(2));
        start = 10;
      }

      if (waiting.length < start + 4 + length) return;

      const mask = waiting.subarray(start, start + 4);
      const body = Buffer.from(waiting.subarray(start + 4, start + 4 + length)).map((byte, index) => byte ^ mask[index & 3]);
      waiting = waiting.subarray(start + 4 + length);

      if (kind === 8) {
        socket.end();
        return;
      }

      if (kind === 1) onMessage(body.toString());
    }
  });
}

const cutLive = () => [...listeners].forEach((listener) => listener.socket.destroy());

// ----------------------------------------------------------------- pictures

// The salon's pictures: a plain PNG in its own colour, with a ring in the
// middle, so it shows when one is missing, stretched or cut off.
function drawPicture(name) {
  // The 2021 album's are upright, like most of the salon's
  const [width, height] = name.startsWith('album-2021') ? [400, 640] : [640, 400];
  const colour = [...crypto.createHash('md5').update(name).digest().subarray(0, 3)].map((part) => 70 + (part % 130));
  const rows = Buffer.alloc((width * 3 + 1) * height);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const distance = Math.hypot(x - width / 2, y - height / 2);
      const isRing = distance > 130 && distance < 150;
      const isEdge = x < 8 || y < 8 || x >= width - 8 || y >= height - 8;

      colour.forEach((part, index) => {
        rows[y * (width * 3 + 1) + 1 + x * 3 + index] = isRing || isEdge ? 245 : part - Math.round((y / height) * 40);
      });
    }
  }

  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(rows, { level: 1 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const PICTURES = [
  'album-balayage-1', 'album-balayage-2', 'album-balayage-3', 'album-2021-1', 'album-2021-2',
  'offer-highlights', 'offer-news', 'offer-repair', 'offer-wash', 'salon-richmond',
].map((name) => [`${name}.png`, { data: drawPicture(name), type: 'image/png' }]);

// Album photos have a folder of their own, and every other picture is in "images"
let folders = {};
const folderOf = (name) => (name.startsWith('album-') ? 'collection' : 'images');
const pictureUrl = (name) => `${ADDRESS}/storage/v1/object/public/${folderOf(name)}/${name}`;
const pictureAt = (url) => {
  const [, folder, name] = /\/public\/(\w+)\/([^?]+)/.exec(decodeURIComponent(url ?? '')) ?? [];
  return folders[folder]?.get(name);
};

// ----------------------------------------------------------------- accounts

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

function makeSession(user) {
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  const details = {
    aud: 'authenticated', email: user.email, exp: expiresAt, iat: expiresAt - 3600,
    role: 'authenticated', session_id: newId(), sub: user.id,
  };
  // Shaped like a real token, signed by nobody
  const accessToken = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(details)}.cHJldGVuZA`;
  const refreshToken = `refresh-${newId()}`;

  sessions[accessToken] = user.id;
  sessions[refreshToken] = user.id;

  return {
    access_token: accessToken, expires_at: expiresAt, expires_in: 3600,
    refresh_token: refreshToken, token_type: 'bearer', user: withoutPassword(user),
  };
}

const withoutPassword = ({ password, ...user }) => user;

function addUser(email, password, details = {}, isConfirmed = true) {
  const id = newId();

  users[id] = {
    app_metadata: { provider: 'email', providers: ['email'] }, aud: 'authenticated', created_at: now(), email,
    email_confirmed_at: isConfirmed ? now() : null, id, identities: [{ id, provider: 'email' }], password,
    role: 'authenticated', updated_at: now(), user_metadata: details,
  };
  // The database makes the profile from what was typed when signing up
  db.profiles.push(makeRow('profiles', { ...details, id, updated_at: now(), username: email }));

  return users[id];
}

// Emails that would have been sent, newest last. Their links work once.
let emails = [];

function sendEmail(to, type, redirectTo) {
  emails.push({ isUsed: false, redirectTo, to, token: newId(), type });
  log('EMAIL', type, 'to', to, 'which opens', redirectTo);
}

const verifyUrl = (email) =>
  `${ADDRESS}/auth/v1/verify?token=${email.token}&type=${email.type}&redirect_to=${encodeURIComponent(email.redirectTo)}`;

/** Where the link in an email leads: into the app, signed in. */
function followLink(token) {
  const email = emails.find((item) => item.token === token);
  const user = email && userByEmail(email.to);

  if (!user || email.isUsed) {
    const problem = 'error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired';
    return `${email?.redirectTo ?? 'topone://confirm'}#${problem}`;
  }

  email.isUsed = true;
  user.email_confirmed_at ??= now();
  const session = makeSession(user);

  return `${email.redirectTo}#access_token=${session.access_token}&expires_in=3600&refresh_token=${session.refresh_token}&token_type=bearer&type=${email.type}`;
}

// ------------------------------------------------------------ the salon data

const SALON = '10000000-0000-4000-8000-000000000001';
const PASSWORD = 'Practice1!';

function say(userId, conversationId, content, more = {}) {
  const message = makeRow('messages', { content, conversation_id: conversationId, location_id: SALON, user_id: userId, ...more });
  db.messages.push(message);
  return message;
}

function reset() {
  cutLive();
  db = Object.fromEntries(Object.keys(COLUMNS).map((table) => [table, []]));
  users = {};
  sessions = {};
  emails = [];
  mode = {};
  folders = { collection: new Map(), images: new Map() };
  PICTURES.forEach(([name, picture]) => folders[folderOf(name)].set(name, picture));

  const add = (table, values) => db[table].push(makeRow(table, values));

  add('locations', {
    address_line_1: '1 Example Street', address_line_2: 'Test Town', country: 'United Kingdom', email: 'hello@example.com',
    id: SALON, image_url: pictureUrl('salon-richmond.png'), name: 'Richmond', phone: '020 7946 0123', postcode: 'EX1 1EX',
  });
  for (let day = 0; day < 7; day += 1) {
    // Closed on Sundays
    add('opening_times', { close_time: '18:00', day_of_week: day, is_closed: day === 6, location_id: SALON, open_time: '09:30' });
  }

  [
    ['Hair', 'Ladies', 'Wash, cut & finish', 45, { 'Stylist': 60, 'Senior Stylist': 75, 'Art Director': 95 }],
    ['Hair', 'Ladies', 'Blow dry', 30, { 'Stylist': 35 }],
    ['Hair', 'Gents', 'Cut & finish', 30, { 'Stylist': 40 }],
    ['Colour', 'Ladies', 'Half head highlights', 120, { 'Stylist': 120, 'Senior Stylist': 140 }],
    ['Colour', 'Ladies', 'Root tint', 90, { 'Stylist': 70 }],
    ['Treatments', null, 'Repair treatment', 30, { 'Stylist': 50 }],
    ['Treatments', null, 'Bridal hair', null, { 'Stylist': null }],
    ['Laser', 'Face', 'Upper lip', 15, { 'Single session': 30, '6 sessions': 150 }],
  ].forEach(([mainCategory, serviceCategory, service, duration, prices]) => {
    Object.entries(prices).forEach(([role, price]) => {
      add('services', {
        duration, location_id: SALON, main_category: mainCategory, price, role, service,
        service_category: serviceCategory, sort_order: db.services.length + 1,
      });
    });
  });

  const offer = (sortOrder, picture, title, description, more) =>
    add('banners', {
      created_at: minutesAgo(60 * 24 * 30), description, image_url: pictureUrl(picture), location_id: SALON,
      long_description: `${title}. ${description}. Made up for the test.`, sort_order: sortOrder, title, ...more,
    });
  const covers = (mainCategory, serviceCategory, service) => [
    { main_category: mainCategory, role: null, service, service_category: serviceCategory },
  ];

  offer(1, 'offer-highlights.png', '50% off highlights', 'For new clients', {
    discount_percent: 50, discount_targets: covers('Colour', 'Ladies', 'Half head highlights'), new_clients_only: true,
  });
  offer(2, 'offer-wash.png', '30% off wash and cut', 'For new clients', {
    discount_percent: 30, discount_targets: covers('Hair', 'Ladies', 'Wash, cut & finish'), new_clients_only: true,
  });
  offer(3, 'offer-repair.png', '20% off repair', 'For everyone', {
    discount_percent: 20, discount_targets: covers('Treatments', null, 'Repair treatment'),
  });
  offer(4, 'offer-news.png', 'Late night Thursdays', 'Open until 8pm', {});

  ['Soft caramel ends', 'Honey tones', null].forEach((caption, index) => {
    add('collections', {
      caption, category: 'ladies', image_url: pictureUrl(`album-balayage-${index + 1}.png`), show_captions: true,
      sort_order: 1, subtitle: 'Colour work', title: 'Balayage', year: 2025,
    });
  });
  // Its cover is the second one, zoomed out so its sides are left over
  [1, 2].forEach((number) => {
    add('collections', {
      category: 'mens', image_url: pictureUrl(`album-2021-${number}.png`), sort_order: 2, title: '2021', year: 2021,
      ...(number === 2 ? { cover_x: 0.5, cover_y: 0, cover_zoom: 0.5 } : {}),
    });
  });

  // Staff, with their codes
  addUser('mia@example.com', PASSWORD, { admin_code: 1234, first_name: 'Mia', last_name: 'Stylist', phone_number: '+447700900201' });
  addUser('leo@example.com', PASSWORD, { admin_code: 5678, first_name: 'Leo', last_name: 'Desk' });

  // Customers who sign in during the tests
  addUser('cara@example.com', PASSWORD, { first_name: 'Cara', last_name: 'Hill', phone_number: '+447700900301' });
  addUser('fern@example.com', PASSWORD, { first_name: 'Fern', last_name: 'Wood', phone_number: '+447700900302' });
  addUser('nora@example.com', PASSWORD, { first_name: 'Nora', last_name: 'Lane' });
  const tess = addUser('tess@example.com', PASSWORD, { first_name: 'Tess', last_name: 'Moor', phone_number: '+447700900303' });
  const older = newId();
  for (let line = 1; line <= 14; line += 1) {
    say(tess.id, older, `Older message ${line}`, {
      created_at: minutesAgo(600 - line), is_read: true, sender_is_admin: line % 2 === 0,
    });
  }

  // Customers who have already written to the salon
  const aisha = addUser('aisha@example.com', PASSWORD, { first_name: 'Aisha', last_name: 'Khan', phone_number: '+447700900401' });
  say(
    aisha.id,
    newId(),
    '[BOOKING_REQUEST] Aisha Khan would like to book for\nWash, cut & finish (Stylist)\n\nPreferred dates:\nTue Dec 29, Morning\n\n(Please Aisha Khan wait for an admin to respond)',
    { created_at: minutesAgo(50) }
  );
  const ben = addUser('ben@example.com', PASSWORD, { first_name: 'Ben', last_name: 'Okafor', phone_number: '+447700900402' });
  const bens = newId();
  for (let line = 1; line <= 16; line += 1) {
    say(ben.id, bens, `Practice line ${line}`, { created_at: minutesAgo(300 - line), is_read: true, sender_is_admin: line % 2 === 0 });
  }
  const dina = addUser('dina@example.com', PASSWORD, { first_name: 'Dina', last_name: 'Shaw', phone_number: '+447700900403' });
  const dinas = newId();
  say(dina.id, dinas, 'Thanks, see you soon', { created_at: minutesAgo(2000), is_read: true });
  add('conversation_metadata', { closed_at: minutesAgo(1900), conversation_id: dinas });

  log('RESET');
}

// ----------------------------------------------------- answering the app

// How the tests make things go wrong:
//   down: true            no connection at all
//   downFor: 2000         no connection from the app's next request until that many milliseconds later
//   noLive: true          live updates don't connect
//   fail: ['messages:POST']   that request fails, the rest work
//   loseAnswer: 'messages:POST'   it's saved, but the app never hears so (once)
let mode = {};
let lostRequests = [];

const brief = (values) =>
  JSON.stringify(values, (name, value) => (typeof value === 'string' && value.length > 90 ? `${value.slice(0, 90)}…` : value));

function answerAuth({ body, json, request, response, url, userId }) {
  const path = url.pathname.slice('/auth/v1/'.length);
  const user = users[userId];

  if (path === 'signup') {
    if (userByEmail(body.email)) {
      // The real one doesn't say outright that the email is taken
      return json(200, { ...withoutPassword(userByEmail(body.email)), id: newId(), identities: [] });
    }
    const added = addUser(body.email, body.password, body.data ?? {}, false);
    log('SIGNED UP', body.email, brief(body.data));
    sendEmail(body.email, 'signup', url.searchParams.get('redirect_to'));
    return json(200, withoutPassword(added));
  }

  if (path === 'token' && url.searchParams.get('grant_type') === 'password') {
    const found = userByEmail(body.email);
    if (!found || found.password !== body.password) {
      log('SIGN IN refused', brief(body.email));
      return json(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    }
    if (!found.email_confirmed_at) {
      return json(400, { code: 400, error_code: 'email_not_confirmed', msg: 'Email not confirmed' });
    }
    log('SIGNED IN', body.email);
    return json(200, makeSession(found));
  }

  if (path === 'token') {
    const found = users[sessions[body.refresh_token]];
    return found
      ? json(200, makeSession(found))
      : json(400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' });
  }

  if (path === 'user') {
    if (!user) {
      return json(403, { code: 403, error_code: 'user_not_found', msg: 'User from sub claim in JWT does not exist' });
    }
    if (request.method === 'PUT' && body.password) {
      if (body.password === user.password) {
        return json(422, { code: 422, error_code: 'same_password', msg: 'New password should be different from the old password.' });
      }
      user.password = body.password;
      log('PASSWORD CHANGED', user.email);
    }
    return json(200, withoutPassword(user));
  }

  if (path === 'recover') {
    if (userByEmail(body.email)) sendEmail(body.email, 'recovery', url.searchParams.get('redirect_to'));
    return json(200, {});
  }

  if (path === 'verify') {
    response.writeHead(303, { location: followLink(url.searchParams.get('token')) });
    return response.end();
  }

  if (path === 'logout') {
    log('SIGNED OUT', user?.email ?? '');
    response.writeHead(204);
    return response.end();
  }

  return json(404, { msg: `The pretend server doesn't know ${url.pathname}` });
}

function answerStorage({ body, json, raw, request, response, url, userId }) {
  const path = decodeURIComponent(url.pathname.slice('/storage/v1/object/'.length));
  // list/images, public/images/a.png or images/a.png
  const [, action, folder, name] = /^(?:(list|public)\/)?(\w+)(?:\/(.+))?$/.exec(path) ?? [];
  const pictures = folders[folder];

  if (action === 'list' && pictures) {
    const names = [...pictures.keys()].slice(0, body.limit ?? 100);
    return json(200, names.map((file) => ({ created_at: now(), id: newId(), metadata: { size: 1 }, name: file })));
  }

  if (action === 'public' && pictures) {
    const picture = pictures.get(name);
    if (!picture) return json(404, { error: 'not_found', message: 'Object not found', statusCode: '404' });
    response.writeHead(200, { 'content-type': picture.type });
    return response.end(picture.data);
  }

  if (!action && pictures && name && ['POST', 'PUT'].includes(request.method)) {
    if (!isStaff(userId)) {
      return json(403, { error: 'Unauthorized', message: 'new row violates row-level security policy', statusCode: '403' });
    }
    pictures.set(name, { data: raw, isUploaded: true, type: request.headers['content-type'] ?? '' });
    log('PHOTO SAVED', name, `${raw.length} bytes`, request.headers['content-type'], 'starting', raw.subarray(0, 4).toString('hex'));
    return json(200, { Id: newId(), Key: path, path: name });
  }

  return json(404, { message: `The pretend server doesn't know ${url.pathname}` });
}

function answerTable({ body, json, request, response, url, userId }) {
  const table = url.pathname.slice('/rest/v1/'.length);
  const isOne = (request.headers.accept ?? '').includes('vnd.pgrst.object');
  const wants = request.headers.prefer ?? '';

  if (table === 'rpc/delete_own_account') {
    if (!users[userId]) return json(401, { code: '42501', message: 'Not signed in' });
    log('ACCOUNT DELETED', users[userId].email);
    db.messages = db.messages.filter((message) => message.user_id !== userId);
    db.profiles = db.profiles.filter((profile) => profile.id !== userId);
    delete users[userId];
    sessions = Object.fromEntries(Object.entries(sessions).filter(([, owner]) => owner !== userId));
    response.writeHead(204);
    return response.end();
  }

  if (!COLUMNS[table]) {
    throw new Refused('PGRST205', `Could not find the table 'public.${table}' in the schema cache`, 404);
  }

  const send = (status, rows) => {
    if (!isOne) return json(status, rows);
    if (rows.length === 1) return json(status, rows[0]);
    throw new Refused('PGRST116', 'JSON object requested, multiple (or no) rows returned', 406);
  };
  // After a change, the rows are only sent back when the app asks for them
  const sendChanged = (status, rows) => {
    if (wants.includes('return=representation')) return send(status, shapeRows(table, rows, url));
    response.writeHead(status === 200 ? 204 : status);
    return response.end();
  };
  const refuse = () => new Refused('42501', `new row violates row-level security policy for table "${table}"`, 403);
  // Nobody can make themselves staff
  const keepCode = (before, after) => {
    if (table === 'profiles' && (before?.admin_code ?? null) !== after.admin_code) {
      throw new Refused('42501', 'admin_code can only be changed by the salon owner', 403);
    }
  };
  const isLive = ['conversation_metadata', 'messages'].includes(table);

  if (request.method === 'GET') {
    return send(200, shapeRows(table, findRows(table, url).filter((row) => canRead(table, row, userId)), url));
  }

  // Only how many there are: the number of unread messages
  if (request.method === 'HEAD') {
    const count = findRows(table, url).filter((row) => canRead(table, row, userId)).length;
    response.writeHead(200, { 'content-range': `*/${count}`, 'content-type': 'application/json' });
    return response.end();
  }

  if (request.method === 'POST') {
    const isUpsert = wants.includes('resolution=merge-duplicates');
    const keys = (url.searchParams.get('on_conflict') ?? keyOf(table)).split(',');
    const saved = [].concat(body).map((item) => {
      const values = readValues(table, item);
      const before =
        isUpsert && db[table].find((row) => keys.every((name) => values[name] != null && row[name] === values[name]));

      if (before) {
        const after = check(table, { ...before, ...values });
        if (!canChange(table, before, userId)) throw refuse();
        keepCode(before, after);
        Object.assign(before, after);
        log('SAVED', table, brief(item));
        if (isLive) tellListeners(table, 'UPDATE', before);
        return before;
      }

      const row = makeRow(table, values);
      if (!canAdd(table, row, userId)) throw refuse();
      keepCode(null, row);
      if (db[table].some((other) => hasSameKey(table, row, other))) {
        log('SENT TWICE, refused', table);
        throw new Refused('23505', `duplicate key value violates unique constraint "${table}_pkey"`, 409);
      }
      db[table].push(row);
      log('ADDED', table, brief(item));
      if (isLive) tellListeners(table, 'INSERT', row);
      return row;
    });

    return sendChanged(201, saved);
  }

  if (request.method === 'PATCH') {
    const values = readValues(table, body);
    const rows = findRows(table, url).filter((row) => canChange(table, row, userId));
    const changed = rows.map((row) => {
      const after = check(table, { ...row, ...values });
      keepCode(row, after);
      return after;
    });
    rows.forEach((row, index) => Object.assign(row, changed[index]));
    log('CHANGED', table, `${rows.length} row(s)`, brief(body));
    if (isLive) rows.forEach((row) => tellListeners(table, 'UPDATE', row));
    return sendChanged(200, rows);
  }

  if (request.method === 'DELETE') {
    const rows = isStaff(userId) ? findRows(table, url) : [];
    for (const row of table === 'locations' ? rows : []) {
      const holder = ['banners', 'services'].find((other) => db[other].some((item) => item.location_id === row.id));
      if (holder) {
        throw new Refused('23503', `update or delete on table "locations" violates foreign key constraint on table "${holder}"`, 409);
      }
    }
    db[table] = db[table].filter((row) => !rows.includes(row));
    log('DELETED', table, `${rows.length} row(s)`);
    return sendChanged(200, rows);
  }

  throw new Refused('PGRST117', `Unsupported HTTP method: ${request.method}`, 405);
}

// ------------------------------------------------------- what the tests ask

/** Compares with "*" standing for anything, and null for empty. */
function isLike(value, wanted) {
  if (wanted === null || typeof wanted !== 'string' || !wanted.includes('*')) return value === wanted;
  const pattern = wanted.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[\\s\\S]*');
  return new RegExp(`^${pattern}$`).test(String(value ?? ''));
}

/** What's wrong with the thing a test expects, or null when it's right. */
function findProblem(expected) {
  const user = expected.of && userByEmail(expected.of);

  if (expected.of && !user && expected.exists !== false) return `${expected.of} has no account`;

  if ('exists' in expected) {
    return Boolean(user) === expected.exists ? null : `${expected.of} ${user ? 'still has' : 'has no'} account`;
  }

  if (expected.password) {
    return user.password === expected.password ? null : `${expected.of}'s password isn't the one expected`;
  }

  if (expected.listening) {
    const isListening = [...listeners].some(
      (listener) =>
        listener.userId === user.id &&
        Object.values(listener.topics).flat().some((item) => item.table === expected.listening)
    );
    return isListening ? null : `${expected.of}'s app isn't getting live updates`;
  }

  if (!db[expected.table]) return `There's no table called ${expected.table}`;

  const rows = db[expected.table].filter(
    (row) =>
      (!user || (row.user_id ?? row.id) === user.id) &&
      Object.entries(expected.where ?? {}).every(([name, wanted]) => isLike(row[name], wanted))
  );
  const isRightNumber = 'count' in expected ? rows.length === expected.count : rows.length > 0;

  if (!isRightNumber) {
    const latest = db[expected.table].filter((row) => !user || (row.user_id ?? row.id) === user.id).slice(-3);
    return `expected ${expected.count ?? 'some'} in ${expected.table}, found ${rows.length}. The latest there: ${brief(latest)}`;
  }

  // A setting with the ids of these photos, in this order
  if (expected.photos) {
    const nameOf = (id) => db.collections.find((photo) => photo.id === id)?.image_url.split('/').pop().replace('.png', '') ?? id;
    const names = (rows[0].value ?? '').split(',').filter(Boolean).map(nameOf);
    if (names.join() !== expected.photos.join()) return `the photos are: ${names.join(', ') || 'none'}`;
  }

  if (expected.photo) {
    // An iPhone photo that failed to load can be saved as an empty file or as words
    const bad = rows.map((row) => pictureAt(row[expected.photo])).find(
      (picture) => !picture?.isUploaded || picture.data.length < 2000 || picture.data.readUInt16BE(0) !== 0xffd8
    );
    if (bad !== undefined || rows.some((row) => !pictureAt(row[expected.photo]))) {
      return `the picture isn't a photo from the phone (${bad ? `${bad.data.length} bytes, uploaded: ${Boolean(bad.isUploaded)}` : 'missing'})`;
    }
  }

  return null;
}

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// What `record` saves: what every thread of the app is doing for two seconds,
// and what keeps the Mac busy. Only a Mac has these programs.
const RECORD = `
  app=$(pgrep -f 'TopOne.*[.]app/TopOne' | head -1)
  top -l 2 -s 1 -n 25 -o cpu -stats pid,command,cpu,state,time | tail -40 > "$1-mac.txt"
  sample "$app" 2 -file "$1-app.txt"
`;
let isWatching = false;
const records = [];

const FOR_TESTS = {
  reset: () => {
    reset();
    return {};
  },

  /** {"down":true}: see `mode` above. {} puts everything right again. */
  mode: (wanted) => {
    mode = wanted;
    lostRequests = [];
    log('TEST', brief(wanted));
    if (mode.down || mode.noLive) cutLive();
    return {};
  },

  /** {"path":"/auth/v1/user"}: the last {"downFor"} or {"down"} really lost that, or the test proves nothing. */
  'expect-lost': ({ path }) => {
    if (!lostRequests.some((url) => url.startsWith(path))) {
      throw new Error(`${path} wasn't lost, only: ${lostRequests.join(', ') || 'nothing'}`);
    }
    return {};
  },

  /** {"email":"new@example.com"}: someone signs up, and is sent the link to confirm their email. */
  'signs-up': ({ email }) => {
    addUser(email, 'Practice1!', { first_name: 'New', last_name: 'Person', phone_number: '+447700900307' }, false);
    log('SIGNED UP', email);
    sendEmail(email, 'signup', 'topone://confirm');
    return {};
  },

  /** {"on":true}: writes down all the app asks for from now on, and its live messages. */
  watch: ({ on }) => {
    isWatching = on;
    return {};
  },

  /** {"title":"Festive blow dry","description":"This week"}: the salon adds an offer, after the others. */
  'add-offer': (values) => {
    const last = Math.max(0, ...db.banners.map((banner) => banner.sort_order));
    const offer = makeRow('banners', {
      image_url: pictureUrl('offer-news.png'), location_id: db.locations[0].id, sort_order: last + 1, ...values,
    });
    db.banners.push(offer);
    log('THE SALON ADDED', offer.title);
    tellListeners('banners', 'INSERT', offer);
    return {};
  },

  /**
   * {"offers_title":"This week","looks_photos":["album-2021-1"]}: staff change the
   * words and photos on the customers' Home page. What's left out is as it was at
   * first, and a photo that doesn't exist has been deleted since.
   */
  'change-home': (values) => {
    db.app_settings = db.app_settings.filter(({ key }) => !key.startsWith('home_'));
    Object.entries(values).forEach(([name, value]) => {
      const idOf = (picture) => db.collections.find((photo) => photo.image_url.endsWith(`/${picture}.png`))?.id ?? newId();
      db.app_settings.push(makeRow('app_settings', {
        key: `home_${name}`, value: Array.isArray(value) ? value.map(idOf).join(',') : value,
      }));
    });
    log('STAFF CHANGED HOME', brief(values));
    return {};
  },

  /**
   * {"closed":[0,1,"12"],"open":{"13":["10:00","11:30"]}}: staff set the salon's
   * holiday hours. A number is that many days from today, and a text is a day of
   * next month. Answers with the first two closed days, written as the app does.
   */
  'holiday-hours': ({ closed = [], open = {} }) => {
    const [year, month, today] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' })
      .format(new Date()).split('-').map(Number);
    const dateOf = (day) =>
      new Date(typeof day === 'number' ? Date.UTC(year, month - 1, today + day) : Date.UTC(year, month, Number(day)));
    const add = (day, hours) =>
      db.holiday_hours.push(makeRow('holiday_hours', { day: dateOf(day).toISOString().slice(0, 10), location_id: SALON, ...hours }));

    db.holiday_hours = [];
    closed.forEach((day) => add(day, { is_closed: true }));
    Object.entries(open).forEach(([day, [open_time, close_time]]) => add(day, { close_time, is_closed: false, open_time }));
    log('STAFF SET HOLIDAY HOURS', brief({ closed, open }));

    // "Fri, 25 Dec 2026 00:00:00 GMT"
    const [first, last] = closed.map((day) => /^(\w+), 0?(\d+) (\w+)/.exec(dateOf(day).toUTCString()).slice(1));
    return last ? { days: `${first.slice(0, first[2] === last[2] ? 2 : 3).join(' ')} – ${last.join(' ')}` } : {};
  },

  /** {"table":"locations"}: sends the news that the first row of a table changed. */
  news: ({ table }) => {
    log('NEWS about', table);
    tellListeners(table, 'UPDATE', db[table][0]);
    return {};
  },

  /** {"as":"stuck"}: saves what the app and the Mac are doing right now, in maestro-out/. */
  record: async ({ as }) => {
    const name = `${records.length + 1}-${as}`;
    records.push(name);
    log('RECORDING', name);
    fs.mkdirSync('maestro-out', { recursive: true });
    await new Promise((resolve) => {
      execFile('sh', ['-c', RECORD, 'sh', path.resolve('maestro-out', name)], { timeout: 30000 }, resolve);
    });
    return {};
  },

  'expect-no-records': () => {
    if (records.length > 0) throw new Error(`It got stuck: ${records.join(', ')}`);
    return {};
  },

  /** Cuts live updates once, as happens when a phone changes network. */
  'cut-live': () => {
    cutLive();
    log('TEST cut the live updates');
    return {};
  },

  /** {"to":"cara@example.com","text":"Hello"}: the salon answers a customer. */
  'salon-says': ({ text, to }) => {
    const user = userByEmail(to);
    const last = db.messages.filter((message) => message.user_id === user.id).at(-1);
    log('THE SALON SAYS', brief(text));
    tellListeners('messages', 'INSERT', say(user.id, last.conversation_id, text, { sender_is_admin: true }));
    return {};
  },

  /** {"from":"ben@example.com","text":"Hello"}: a customer writes in their latest chat. */
  'customer-says': ({ from, text }) => {
    const user = userByEmail(from);
    const last = db.messages.filter((message) => message.user_id === user.id).at(-1);
    log('A CUSTOMER SAYS', brief(text));
    tellListeners('messages', 'INSERT', say(user.id, last?.conversation_id ?? newId(), text));
    return {};
  },

  /** {"to":"cara@example.com","isOpen":false}: the salon closes or reopens a customer's chat. */
  'close-chat': ({ isOpen = false, to }) => {
    const last = db.messages.filter((message) => message.user_id === userByEmail(to).id).at(-1);
    const chat = { closed_at: isOpen ? null : now(), conversation_id: last.conversation_id };
    db.conversation_metadata = db.conversation_metadata.filter((item) => item.conversation_id !== last.conversation_id);
    db.conversation_metadata.push(chat);
    log('THE SALON', isOpen ? 'REOPENED' : 'CLOSED', 'the chat with', to);
    tellListeners('conversation_metadata', 'UPDATE', chat);
    return {};
  },

  /**
   * {"to":"cara@example.com"}: the link in the newest email to them. With
   * "inApp" it's where that link ends up, without going through Safari.
   */
  link: ({ inApp = false, to }) => {
    const email = emails.filter((item) => item.to === to).at(-1);
    if (!email) throw new Error(`No email was sent to ${to}`);
    return { url: inApp ? followLink(email.token) : verifyUrl(email) };
  },

  /**
   * Waits up to 10 seconds for something to be true, for example:
   *   {"table":"messages","of":"cara@example.com","where":{"content":"*Blow dry*"},"count":1}
   *   {"table":"banners","where":{"title":"New"},"photo":"image_url"}
   *   {"table":"app_settings","where":{"key":"home_looks_photos"},"photos":["album-2021-1"]}
   *   {"of":"cara@example.com","password":"…"}, {"of":…,"exists":false}, {"of":…,"listening":"messages"}
   * With "settle" it must also still be true that many milliseconds later.
   */
  expect: async (expected) => {
    const until = Date.now() + 10000;
    let problem = findProblem(expected);

    while (problem && Date.now() < until) {
      await pause(200);
      problem = findProblem(expected);
    }

    if (!problem && expected.settle) {
      await pause(expected.settle);
      problem = findProblem(expected);
    }

    if (problem) throw new Error(problem);
    return {};
  },
};

// ------------------------------------------------------------------- server

const server = http.createServer((request, response) => {
  const parts = [];

  request.on('data', (part) => parts.push(part));
  request.on('end', async () => {
    const raw = Buffer.concat(parts);
    const url = new URL(request.url, ADDRESS);
    const json = (status, value) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(value));
    };
    let body = {};

    try {
      body = raw.length > 0 ? JSON.parse(raw) : {};
    } catch {
      // A photo, which isn't JSON
    }

    if (url.pathname.startsWith('/t/')) {
      try {
        const task = FOR_TESTS[url.pathname.slice(3)];
        if (!task) throw new Error(`There's no ${url.pathname}`);
        // On its way here a \n in a text can become a real line break
        const asked = raw.toString().replace(/"(?:[^"\\]|\\.)*"/g, (text) => text.replace(/\n/g, '\\n'));
        json(200, { isFine: true, ...(await task(JSON.parse(asked || '{}'))) });
      } catch (error) {
        log('TEST FAILED', error.message);
        json(200, { isFine: false, problem: error.message });
      }
      return;
    }

    if (isWatching) log('  asked', request.method, decodeURIComponent(url.pathname + url.search).slice(0, 120));

    if (mode.downFor) {
      setTimeout(() => {
        mode = {};
        log('TEST The connection is back. Lost:', lostRequests.join(', '));
      }, mode.downFor);
      mode = { down: true };
    }

    if (mode.down) {
      lostRequests.push(request.url);
      request.socket.destroy();
      return;
    }

    const userId = sessions[(request.headers.authorization ?? '').replace('Bearer ', '')];
    const [, area, name] = /^\/(auth|rest|storage)\/v1\/(\w*)/.exec(url.pathname) ?? [];
    const answer = { auth: answerAuth, rest: answerTable, storage: answerStorage }[area];
    const asked = `${name}:${request.method}`;

    try {
      if (!answer) throw new Refused('404', `The pretend server doesn't know ${url.pathname}`, 404);

      if ((mode.fail ?? []).includes(asked)) {
        log('TEST made this fail', asked);
        throw new Refused('XX000', 'The pretend server was told to fail', 500);
      }

      if (mode.loseAnswer === asked) {
        mode = {};
        answer({ body, json: () => {}, raw, request, response: { end() {}, writeHead() {} }, url, userId });
        log('TEST lost the answer to', asked);
        request.socket.destroy();
        return;
      }

      answer({ body, json, raw, request, response, url, userId });
    } catch (error) {
      const isExpected = error instanceof Refused;
      log(isExpected ? 'REFUSED' : 'SERVER BUG', request.method, url.pathname, isExpected ? error.message : error.stack);
      json(error.status ?? 500, { code: error.code ?? 'XX000', details: null, hint: null, message: error.message });
    }
  });
});

server.on('upgrade', listen);
reset();
server.listen(PORT, () => log(`The pretend server is on, at ${ADDRESS}`));
