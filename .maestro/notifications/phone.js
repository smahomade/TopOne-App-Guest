// Does to the simulated iPhone what Maestro can't: sends it a notification and
// taps the banner. Maestro doesn't see a banner over an open app, so this
// compares pictures of the top of the screen to know when one has dropped down,
// and then taps it with Maestro's own fake finger.
//
//   UDID=... BUNDLE=... OUT=... node .maestro/notifications/phone.js    on http://localhost:54998
//
// The message it's about is saved on the full test's pretend server first, as
// the other app would do it. The conversation counts as opened once the app has
// marked that message as read, which it only does with that chat on screen.
//
// The customer app and the staff app use the same file: change both together.

const { execFile, spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const PORT = 54998;
const SALON = 'http://localhost:54999';
const { BUNDLE, OUT, UDID } = process.env;
const startedAt = Date.now();

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const seconds = (since) => ((Date.now() - since) / 1000).toFixed(1);
const log = (...words) => console.log(`${seconds(startedAt).padStart(7)}s  ${words.join(' ')}`);

/** For the report: notes.txt. */
function note(text) {
  log('NOTE', text);
  fs.appendFileSync(path.join(OUT, 'notes.txt'), `${text}\n`);
}

const run = (command, args, timeout = 60000) =>
  new Promise((resolve) => {
    execFile(command, args, { timeout }, (error, stdout, stderr) => {
      resolve({ error, text: `${stdout}${stderr}`.trim() });
    });
  });
const simctl = (...args) => run('xcrun', ['simctl', ...args]);

// ----------------------------------------------------------------- pictures

function readBmp(file) {
  const data = fs.readFileSync(file);
  const start = data.readUInt32LE(10);
  const width = data.readInt32LE(18);
  const height = data.readInt32LE(22);
  const bytes = data.readUInt16LE(28) / 8;
  const row = Math.ceil((width * bytes) / 4) * 4;
  // Usually kept upside down
  const at = (x, y) => start + (height > 0 ? height - 1 - y : y) * row + x * bytes;

  return { at, data, file, height: Math.abs(height), width };
}

let pictures = 0;

async function look() {
  pictures += 1;
  const file = path.join(OUT, `look-${pictures % 4}.bmp`);
  const { error, text } = await simctl('io', UDID, 'screenshot', '--type=bmp', file);

  if (error) {
    // This version may not do that kind
    const png = path.join(OUT, 'look.png');
    const second = await simctl('io', UDID, 'screenshot', png);
    if (second.error) throw new Error(`No picture of the screen: ${text} / ${second.text}`);
    await run('sips', ['-s', 'format', 'bmp', png, '--out', file]);
  }

  return readBmp(file);
}

const save = (name) => simctl('io', UDID, 'screenshot', path.join(OUT, `${name}.png`));

// Where banners drop down, in points: just under the clock of an iPhone 12 Pro
const [TOP, BOTTOM, WIDE] = [44, 170, 390];

/** How much of that strip is different, and where its middle is. */
function compare(before, now, bottom = BOTTOM) {
  const scale = now.width / WIDE;
  let [changed, all] = [0, 0];
  let [first, last] = [null, null];

  for (let y = TOP; y < bottom; y += 1) {
    let inRow = 0;
    let row = 0;

    for (let x = 14; x < WIDE - 14; x += 2) {
      const a = before.at(Math.round(x * scale), Math.round(y * scale));
      const b = now.at(Math.round(x * scale), Math.round(y * scale));
      const difference = [0, 1, 2].reduce((sum, part) => sum + Math.abs(before.data[a + part] - now.data[b + part]), 0);
      row += 1;
      if (difference > 12) inRow += 1;
    }

    changed += inRow;
    all += row;
    if (inRow > row * 0.25) {
      first ??= y;
      last = y;
    }
  }

  return { first, last, middle: first === null ? 84 : Math.min(110, Math.round((first + last) / 2)), share: changed / all };
}

/** The screen once nothing moves at the top any more. */
async function lookWhenStill() {
  let before = await look();

  for (let turn = 0; turn < 10; turn += 1) {
    await pause(400);
    const now = await look();
    if (compare(before, now).share < 0.004) return now;
    before = now;
  }

  log('The top of the screen keeps moving');
  return before;
}

/** The banner, once it has stopped moving, or null if none has come. */
async function waitForBanner(before, ms) {
  const until = Date.now() + ms;
  let last = null;

  while (Date.now() < until) {
    const now = await look();
    const change = compare(before, now);
    log(`   ${(change.share * 100).toFixed(1)}% of the top is different, rows ${change.first} to ${change.last}`);

    if (change.share > 0.05 && last && Math.abs(change.share - last.share) < 0.03) {
      return { ...change, picture: now.file };
    }
    last = change.share > 0.05 ? change : null;
  }

  return null;
}

// ------------------------------------------------------------------ the tap

let driver = 'http://127.0.0.1:22087';

/** Maestro's helper on the phone, which does its taps. */
async function findDriver() {
  const isThere = async (address) => {
    try {
      return (await fetch(`${address}/status`, { signal: AbortSignal.timeout(5000) })).ok;
    } catch {
      return false;
    }
  };

  if (await isThere(driver)) return;

  const { text } = await run('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN']);
  const ports = [...text.matchAll(/^maestro\S*\s.*:(\d+) \(LISTEN\)/gm)].map((match) => match[1]);
  log('Maestro is not on its usual port. Others it may be on:', ports.join(', ') || 'none');

  for (const port of ports) {
    if (await isThere(`http://127.0.0.1:${port}`)) {
      driver = `http://127.0.0.1:${port}`;
      return;
    }
  }
}

async function tap(x, y) {
  const response = await fetch(`${driver}/touch`, {
    body: JSON.stringify({ x, y }),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
    signal: AbortSignal.timeout(20000),
  });

  return `${response.status} ${await response.text()}`.trim();
}

// ------------------------------------------------------ the pretend server

async function ask(method, where, { body, token, wants } = {}) {
  const response = await fetch(`${SALON}${where}`, {
    body: body && JSON.stringify(body),
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(wants ? { prefer: wants } : {}),
    },
    method,
  });
  const answer = await response.json();

  if (!response.ok) throw new Error(`The pretend server said ${response.status}: ${JSON.stringify(answer)}`);
  return answer;
}

const signIn = (email) =>
  ask('POST', '/auth/v1/token?grant_type=password', { body: { email, password: 'Practice1!' } });

/**
 * Saves the message: from the salon when `to` is given, otherwise from the
 * customer. `chat` is a piece of the conversation it goes in, or "new".
 */
async function write({ chat, from, text, to }) {
  const staff = await signIn('mia@example.com');
  const customer = from ? await signIn(from) : null;
  const [{ id: customerId }] = await ask('GET', `/rest/v1/profiles?username=eq.${to ?? from}`, { token: staff.access_token });
  const theirs = await ask('GET', `/rest/v1/messages?user_id=eq.${customerId}&order=created_at.asc`, { token: staff.access_token });
  const [{ id: salon }] = await ask('GET', '/rest/v1/locations', { token: staff.access_token });
  const inChat = chat === 'new' ? null : theirs.find((message) => message.content.includes(chat));

  if (chat !== 'new' && !inChat) throw new Error(`${to ?? from} has no chat with "${chat}" in it`);

  const [message] = await ask('POST', '/rest/v1/messages', {
    body: {
      content: text,
      conversation_id: inChat?.conversation_id ?? crypto.randomUUID(),
      location_id: inChat?.location_id ?? salon,
      sender_is_admin: Boolean(to),
      user_id: customerId,
    },
    token: (customer ?? staff).access_token,
    wants: 'return=representation',
  });
  const unread = await ask(
    'GET',
    `/rest/v1/messages?is_read=eq.false&sender_is_admin=eq.${Boolean(to)}${to ? `&user_id=eq.${customerId}` : ''}`,
    { token: staff.access_token }
  );

  return { message, staff: staff.access_token, unread: unread.length };
}

/** Whether the app has had that message on screen. */
async function isRead(message, staff) {
  const [{ is_read: hasBeenShown }] = await ask('GET', `/rest/v1/messages?id=eq.${message.id}`, { token: staff });
  return hasBeenShown;
}

/**
 * The notification about a message, shaped as Expo sends them to Apple. The
 * words are from phone_notifications_for, in scripts/phone_notifications.sql of
 * the customer app.
 */
function makeNotification(name, { message, text, to, unread }) {
  const [title, body] = to
    ? ['The salon has replied', 'Tap to read the message.']
    : [text.startsWith('[BOOKING_REQUEST]') ? 'New booking request' : 'New message from a customer', 'Tap to read it and reply.'];
  const payload = { aps: { alert: { title, body }, badge: unread, sound: 'default' }, body: { conversationId: message.conversation_id } };
  const file = path.join(OUT, `${name}.json`);
  fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`);
  log('NOTIFICATION', name, JSON.stringify(payload));

  return file;
}

// ------------------------------------------------------------- what it does

/** A film of the screen, if the Mac manages it. */
async function startFilm(name) {
  const film = spawn('xcrun', ['simctl', 'io', UDID, 'recordVideo', '--codec=h264', '--force', path.join(OUT, `${name}.mp4`)]);
  const hasEnded = new Promise((resolve) => { film.on('close', resolve); film.on('error', resolve); });
  let said = '';
  film.stdout.on('data', (data) => { said += data; });
  film.stderr.on('data', (data) => { said += data; });

  for (let turn = 0; turn < 40 && !/started/i.test(said); turn += 1) await pause(250);
  log('Film:', said.trim().replace(/\s+/g, ' ') || 'says nothing');

  return async () => {
    film.kill('SIGINT');
    await Promise.race([hasEnded, pause(20000)]);
  };
}

let isPushServiceOn = false;

/** run.sh switches it off, because it keeps the whole Mac busy. */
async function switchPushServiceOn() {
  const { text: root } = await simctl('getenv', UDID, 'SIMULATOR_ROOT');

  for (const order of [
    ['enable', 'system/com.apple.apsd'],
    ['bootstrap', 'system', `${root}/System/Library/LaunchDaemons/com.apple.apsd.plist`],
    ['kickstart', 'system/com.apple.apsd'],
  ]) {
    const { text } = await run('xcrun', ['simctl', 'spawn', UDID, 'launchctl', ...order], 30000);
    log('launchctl', order[0], '->', text || 'fine');
  }

  const { text } = await run('sh', ['-c', `xcrun simctl spawn ${UDID} launchctl list | grep com.apple.apsd`], 30000);
  isPushServiceOn = text !== '';
  note(`The phone's push service is ${isPushServiceOn ? `on now (${text.replace(/\s+/g, ' ')})` : 'still off'}`);
  await pause(4000);
}

const COMMANDS = {
  /** {"name":"5-card"}: a picture of the screen, exactly as it is. */
  look: async ({ name }) => {
    await save(name);
    return {};
  },

  /** {"of":"mia@example.com"}: waits until the app gets live updates (again). */
  live: async ({ of }) => {
    for (let turn = 1; turn <= 6; turn += 1) {
      const { isFine } = await ask('POST', '/t/expect', { body: { listening: 'messages', of } });
      if (isFine) return {};
    }
    throw new Error(`${of}'s app didn't get its live updates back within a minute`);
  },

  /**
   * For a chat that's on the screen, with the live link down: the message only
   * shows once its notification arrives, and no banner drops down for it.
   *   {"name":"6-chat-on-screen","to":"cara@example.com","chat":"BOOKING_REQUEST","text":"Bring a photo"}
   */
  arrive: async ({ chat, from, name, text, to }) => {
    const { message, staff, unread } = await write({ chat, from, text, to });
    const file = makeNotification(name, { message, text, to, unread });

    await pause(6000);
    await save(`${name}-1-before`);
    if (await isRead(message, staff)) throw new Error(`${name}: the message showed without its notification, so this proves nothing`);

    const stopFilm = await startFilm(name);

    try {
      const before = await lookWhenStill();
      const sentAt = Date.now();
      const sent = await simctl('push', UDID, BUNDLE, file);
      log('simctl push:', sent.text || 'fine');

      // A banner stays for about 5 seconds. Lower down, the chat itself moves.
      let [most, shown] = [0, null];
      while (Date.now() < sentAt + 45000 && (shown === null || Date.now() < sentAt + 10000)) {
        const now = await look();
        const { share } = compare(before, now, 106);
        if (share > most) {
          most = share;
          fs.copyFileSync(now.file, path.join(OUT, `${name}-top.bmp`));
        }
        if (shown === null && (await isRead(message, staff))) shown = seconds(sentAt);
        log(`   ${(share * 100).toFixed(1)}% of the top is different, message ${shown === null ? 'not on screen yet' : 'on screen'}`);
      }

      await save(`${name}-2-after`);
      if (most > 0) {
        await run('sips', ['-s', 'format', 'png', path.join(OUT, `${name}-top.bmp`), '--out', path.join(OUT, `${name}-top.png`)]);
        fs.rmSync(path.join(OUT, `${name}-top.bmp`), { force: true });
      }
      note(
        `${name}: 6s after it was sent the message wasn't on screen. ` +
          (shown === null ? `It still wasn't 45s after its notification.` : `Its notification brought it within ${shown}s.`) +
          ` At most ${(most * 100).toFixed(1)}% of the top changed (a banner changes about 60%).`
      );
      if (shown === null) throw new Error(`${name}: the notification arrived but its message never showed in the open chat`);
      if (most > 0.3) throw new Error(`${name}: a banner dropped down for the chat that's already on screen`);
      return {};
    } finally {
      await stopFilm();
    }
  },

  /**
   * Sends a notification, waits for its banner, taps it, and waits for the chat.
   *   {"name":"3-app-open","to":"cara@example.com","chat":"BOOKING_REQUEST","text":"11am is free"}
   *   {"name":"4-app-closed","from":"ben@example.com","chat":"new","text":"Hello"}
   */
  notify: async ({ chat, from, name, text, to }) => {
    const { message, staff, unread } = await write({ chat, from, text, to });
    const file = makeNotification(name, { message, text, to, unread });

    await findDriver();
    const stopFilm = await startFilm(name);

    try {
      for (let go = 1; go <= 3; go += 1) {
        const before = await lookWhenStill();
        const sentAt = Date.now();
        const sent = await simctl('push', UDID, BUNDLE, file);
        log(`simctl push, go ${go}:`, sent.text || 'fine');

        const banner = await waitForBanner(before, 15000);

        if (!banner) {
          await save(`${name}-no-banner-${go}`);
          note(`${name}: no banner on go ${go}, with the push service ${isPushServiceOn ? 'on' : 'off'}. simctl push said: ${sent.text || 'nothing'}`);
          if (!isPushServiceOn) await switchPushServiceOn();
          continue;
        }

        const shown = seconds(sentAt);
        const kept = path.join(OUT, `${name}-banner-${go}.bmp`);
        fs.renameSync(banner.picture, kept);
        const tappedAt = Date.now();
        const answer = await tap(WIDE / 2, banner.middle);
        log(`Tapped at ${WIDE / 2},${banner.middle}:`, answer);

        // How it opens, picture by picture
        let isOpen = false;
        for (let turn = 1; !isOpen && Date.now() < tappedAt + 45000; turn += 1) {
          if (turn <= 12) await save(`${name}-then-${go}-${String(turn).padStart(2, '0')}`);
          else await pause(500);
          isOpen = await isRead(message, staff);
        }

        const opened = seconds(tappedAt);
        await run('sips', ['-s', 'format', 'png', kept, '--out', kept.replace('.bmp', '.png')]);
        fs.rmSync(kept, { force: true });

        if (isOpen) {
          note(
            `${name}: the banner showed within ${shown}s, at rows ${banner.first} to ${banner.last}. Tapped at ${WIDE / 2},${banner.middle}. ` +
              `The app had that chat on screen ${opened}s later. Go ${go}, push service ${isPushServiceOn ? 'on' : 'off'}.`
          );
          await pause(1500);
          await save(`${name}-opened`);
          return {};
        }

        await save(`${name}-not-opened-${go}`);
        note(`${name}: the banner showed within ${shown}s and was tapped at ${WIDE / 2},${banner.middle} (${answer}), but the chat wasn't on screen ${opened}s later. Go ${go}.`);
      }

      throw new Error(`${name}: the notification never opened its chat`);
    } finally {
      await stopFilm();
    }
  },
};

const server = http.createServer((request, response) => {
  const parts = [];

  request.on('data', (part) => parts.push(part));
  request.on('end', async () => {
    let answer;

    try {
      const command = COMMANDS[request.url.slice(1)];
      if (!command) throw new Error(`There's no ${request.url}`);
      // On its way here a \n in a text can become a real line break
      const asked = Buffer.concat(parts).toString().replace(/"(?:[^"\\]|\\.)*"/g, (text) => text.replace(/\n/g, '\\n'));
      answer = { isFine: true, ...(await command(JSON.parse(asked || '{}'))) };
    } catch (error) {
      log('FAILED', error.stack);
      answer = { isFine: false, problem: error.message };
    }

    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(answer));
  });
});

server.listen(PORT, () => log(`Ready for ${BUNDLE} on ${UDID}`));
