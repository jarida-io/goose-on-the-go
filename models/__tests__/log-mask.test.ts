// A report is public, so nothing from a home may survive the mask: these are the Pond's own log lines
// with the kinds of thing that get into them.

import { LOG_NAMES, LOG_WORDS } from '@/constants/log-words';
import { errorLines, HIDDEN, logSource, maskLogText } from '@/models/log-mask';
import type { LogEntry } from '@/services/types';

// Made at run time so no scanner reads a credential in this file.
const jwt = [{ alg: 'HS256' }, { sub: 'amina', exp: 1 }].map((p) => btoa(JSON.stringify(p)).replace(/=+$/, '')).join('.') + '.c2lnbmF0dXJl';
const token = Array.from({ length: 40 }, (_, i) => 'a1B2c3D4'[i % 8]).join('');

const entry = (over: Partial<LogEntry>): LogEntry => ({
  id: 1,
  timestamp: '2026-12-20 10:11:12',
  level: 'ERROR',
  source: 'pond_server::room_voice',
  message: 'the engine failed to start',
  metadata: null,
  ...over,
});

describe('the wording an error keeps', () => {
  it.each([
    ['the engine failed to start', 'the engine failed to start'],
    ['Failed to open the database: database is locked', 'Failed to open the database: database is locked'],
    ['model download failed: HTTP 404', 'model download failed: HTTP 404'],
    ['TTS failed: connection refused', 'TTS failed: connection refused'],
    ["the worker didn't start within 30s, retrying", "the worker didn't start within 30s, retrying"],
  ])('%s', (line, kept) => expect(maskLogText(line)).toBe(kept));

  it('hides an id in a line and keeps the words around it', () => {
    expect(maskLogText('[scheduler] task 8f3a11d2-77aa-4c1e-9d55-0242ac120002 failed: connection refused')).toBe(
      '[scheduler] task [hidden] failed: connection refused',
    );
  });

  it('keeps the name of a value and hides the value, however many words it has', () => {
    expect(maskLogText('request failed status=503 error=could not find the key session=abc')).toBe(
      'request failed status=[hidden] error=[hidden] session=[hidden]',
    );
  });
});

describe('what comes after a colon', () => {
  // `schedule_executors.rs` writes a member's preferred name and the household's device names into the
  // error that `cron_scheduler.rs` logs as `Scheduled task {id} failed: {e}`.
  const failed = (why: string) => `Scheduled task 8f3a11d2-77aa-4c1e-9d55-0242ac120002 failed: ${why}`;

  it.each([
    'Max has no paired phone, so the reminder was not delivered',
    'Page has no paired phone, so the reminder was not delivered',
    'the reminder could not be sent to Job\'s phone: member delivery is not set up',
    'did not run: Speaker, back door lock, long table',
    'did not run: Store display',
    'did not run: open speaker, back lock',
  ])('hides a member or a device made of ordinary words: %s', (why) => {
    expect(maskLogText(failed(why))).toBe('Scheduled task [hidden] failed: [hidden]');
  });

  it.each([
    ['could not save memory: the user is not able to hear', 'could not save [hidden]: [hidden]'],
    ['speaker: the back lock', 'speaker: [hidden]'],
    ['device:store display', 'device: [hidden]'],
    ['file not found: Max', 'file not found: [hidden]'],
    ['Max: connection closed', '[hidden]: connection closed'],
  ])('%s', (line, kept) => expect(maskLogText(line)).toBe(kept));

  it.each([
    ['store display: Connection refused (os error 61)', 'connection refused, os error 61'],
    ['error returned from database: (code: 5) database is locked', 'database is locked'],
    ['the back speaker gave HTTP 503', 'HTTP 503'],
    ['out of memory', 'out of memory'],
  ])('names the fault in "%s" and nothing else of it', (why, fault) => {
    expect(maskLogText(failed(why))).toBe(`Scheduled task [hidden] failed: ${fault}`);
  });

  it('reads no fault from what a person said', () => {
    expect(maskLogText('could not send reply: the connection closed on me')).toBe('could not send reply: [hidden]');
  });
});

describe('the list of fixed words', () => {
  // English names that are also words, and common names here, lower case as a person may type them.
  const NAMES = `ace amber angel april archer art ash august autumn baker basil bay bear belle berry bill blessing
    blue bob brook buck buddy carol case cash chance charity chase chip christian clay cliff cole cooper coral crystal
    daisy dale dawn dean destiny diamond drew duke earl ebony ember ernest eve faith forest fox frank gene gift
    ginger given glory grace grant guy hank happy harmony hazel heath heather herb holly honey hope hunter innocent
    iris ivory ivy jack jade jasmine jay jean jet jewel job joy june justice ken king kit lance lane lark laurel lee
    liberty lily long lucky major marina mark mason max may melody memory mercy merit merry miles misty nick
    noble norm olive page pat patience pearl peg penny pepper phoenix pierce pip poppy precious prince princess
    promise prosper prudence queen rain ray reason red reed reign rich river rob robin rocky rod rose royal ruby rusty
    sage sandy scout serenity shepherd sky sterling stone stormy sue summer sunday sunny talent terry trace trinity
    trip troy trust unity vale van victor victory violet wade ward warren will winter wisdom wren wood young zion
    abdi achieng akinyi ali amani amina asha baraka chebet faraja fatuma halima hassan imani juma kamau khadija
    kiprop malaika mumbi mwangi neema njeri nuru otieno pendo rehema salim subira tumaini wambui wanjiku zawadi zuri`
    .trim()
    .split(/\s+/);

  it('has no common given name on it', () => {
    expect(NAMES.filter((name) => LOG_WORDS.has(name))).toEqual([]);
  });
});

describe('what never gets through', () => {
  const lines: [string, string, string[]][] = [
    ['a name', 'pairing from Amina to the pond failed', ['Amina']],
    ['a possessive device name', "could not pair with Grace Wanjiku's iPhone", ['Grace', 'Wanjiku', 'iPhone']],
    ['a lowercase name', 'no voice for juma in the store', ['juma']],
    ['a name that is also a word', 'request from Will and Hope and Mark failed', ['Will', 'Hope', 'Mark']],
    ['an accented name', 'could not load the profile for Ngũgĩ wa Thiong’o', ['Ng', 'wa', 'Thiong']],
    ['an Arabic name', 'could not load the profile for محمد', ['محمد']],
    ['an Amharic name', 'could not load the profile for ሰላም', ['ሰላም']],
    ['a Chinese name', 'could not load the profile for 王小明', ['王']],
    ['a Cyrillic name', 'could not load the profile for Наталья', ['Наталья']],
    ['a Devanagari name', 'could not load the profile for प्रिया', ['प्रिया']],
    ['Swahili speech', 'could not understand: nataka kuwasha taa ya jikoni sasa hivi', ['nataka', 'kuwasha', 'taa', 'jikoni', 'sasa']],
    ['quoted Swahili speech', 'no tool for "niambie hali ya hewa ya kesho"', ['niambie', 'hewa', 'kesho']],
    ['English speech in quotes', 'no tool for "open the door and call the server"', ['door', 'open', 'call']],
    ['English speech after its label', 'could not read reply: open the door and stop', ['door', 'open', 'stop']],
    ['speech in single quotes', "no tool for 'I don't know where the key is'", ['know', 'where', 'key']],
    ['speech in curly quotes', 'no tool for “open the file now”', ['open', 'now']],
    ['a quote cut off', 'could not parse "open the file and read', ['open', 'read']],
    ['escaped quotes', String.raw`could not parse "say \"open the file\" again" after 3`, ['say', 'open', 'again']],
    ['mostly hidden speech', 'could not run: turn on the lamp in the bedroom please', ['turn', 'lamp', 'bedroom']],
    ['a JWT', `the token ${jwt} was refused`, [jwt.slice(0, 12), 'c2ln']],
    ['a bearer token', `request failed Authorization: Bearer ${token}`, [token.slice(0, 8), 'Bearer']],
    ['a key as a value', `connection failed token=${token}`, [token.slice(0, 8)]],
    ['a .local host', 'could not reach kitchen-pond.local on the network', ['kitchen', 'local on', '.local']],
    ['a private host', 'could not reach pond.mutai.lan:4000 on the network', ['mutai', 'lan', '4000']],
    ['an IPv4 address', 'connection to 192.168.1.10:4000 refused', ['192', '168', '4000']],
    ['a short IPv4 address', 'connection to 1.1.1.1 refused', ['1.1']],
    ['an IPv6 address', 'connection to [2001:db8::8a2e:370:7334]:4000 refused', ['2001', 'db8', '7334']],
    ['a link-local address', 'connection to fe80::1%wlan0 refused', ['fe80', 'wlan0', '::1']],
    ['a loopback address', 'connection to ::1 refused', ['::1']],
    ['a MAC address', 'the device a4:cf:12:9b:00:7e was lost', ['a4', 'cf', '7e']],
    ['a URL with a query', 'fetch failed for https://api.example.com/v1/now?lat=-1.28&key=abc', ['example', 'lat', '1.28', 'abc']],
    ['a home path', 'no such file /Users/amina/Library/pond/file.db', ['Users', 'amina', 'Library']],
    ['a path with a space', 'could not open /home/juma/My Files/voice.wav', ['home', 'juma', 'Files', 'voice.wav']],
    ['a Windows path', String.raw`could not open C:\Users\amina\file`, ['Users', 'amina']],
    ['an email', 'no account for amina.w@example.com', ['amina', 'example', '@']],
    ['a phone number', 'could not send to +254 712 345 678 after 2 attempts', ['254', '712', '345', '678']],
    ['a phone number in parentheses', 'could not send to (071) 234-567', ['071', '234', '567']],
    ['a pairing code', 'the code 482913 was refused', ['482913']],
    ['a spaced pairing code', 'the code 482 913 was refused', ['482', '913']],
    ['coordinates', 'no forecast for -1.2921, 36.8219', ['1.29', '36.8', '-1']],
    ['round coordinates', 'no forecast for -1.3, 36.8', ['1.3', '36']],
    ['a time and a date', 'the job from 2026-12-20 10:11:12 was lost', ['2026', '10:11']],
    ['a short code', 'the PIN 482 was refused', ['482']],
    ['a short code after a joining word', 'the code was 482 on the device', ['482']],
    ['a home address', 'no connection for unit 12, block 4', ['12', '4']],
    ['a number beside a hidden word', 'could not connect to flat 12', ['12']],
    ['a capital inside a sentence', 'no connection for Speaker in the network', ['Speaker']],
    ['digits of another script', 'the code ٤٨٢٩١٣ was refused', ['٤٨٢']],
    ['a JSON payload', 'could not parse {"user":"Amina","text":"open the door","n":[1,2,{"x":"key"}]} from the server', ['Amina', 'open', 'door', 'user', 'x']],
    ['a JSON payload cut off', 'could not parse {"user":"Amina","text":"open the', ['Amina', 'open', 'user']],
    ['a debug struct', 'could not store Member { name: "Amina", age: 34 }', ['Amina', 'age', '34', 'Member']],
    ['a line break', 'could not read\nreply: open the door', ['open', 'door']],
    ['a NUL', 'could not read \u0000Amina\u0000', ['Amina', '\u0000']],
  ];

  it.each(lines)('%s', (_what, line, secrets) => {
    const masked = maskLogText(line);
    expect(masked).toContain(HIDDEN);
    for (const secret of secrets) expect(masked).not.toContain(secret);
  });

  it('keeps only its own words, short numbers and punctuation, whatever it is given', () => {
    for (const [, line] of lines) {
      const words = maskLogText(line).replaceAll(HIDDEN, ' ').match(/[^\s()[\].,;:!?=_\-/|]+/g) ?? [];
      for (const word of words) {
        const own = LOG_NAMES.has(word) || LOG_WORDS.has(word.toLowerCase()) || /^\d{1,3}(ms|s|%)?$/.test(word);
        expect([line, word, own]).toEqual([line, word, true]);
      }
    }
  });

  it('reads a very long line quickly and keeps it short', () => {
    for (const long of ['a'.repeat(50_000), '1 '.repeat(25_000), "'a".repeat(25_000), 'a='.repeat(25_000), 'failed to open '.repeat(4_000)]) {
      const from = Date.now();
      expect(maskLogText(long).length).toBeLessThan(260);
      expect(Date.now() - from).toBeLessThan(500);
    }
  });
});

describe('the errors in a report', () => {
  it('names the module, the wording and the cause, and leaves warnings out', () => {
    expect(
      errorLines([
        entry({ metadata: JSON.stringify({ error: 'connection refused', session_id: 's-1', reply: 'Habari Amina' }) }),
        entry({ level: 'WARN', message: 'the engine was slow' }),
      ]),
    ).toEqual(['pond_server::room_voice: the engine failed to start | connection refused']);
  });

  it('reads only a known fault from the cause, which can name a member or a device', () => {
    const cause = (error: string) => errorLines([entry({ metadata: JSON.stringify({ kind: 'task_failed', error }) })]);
    expect(cause('Speaker is offline')).toEqual(['pond_server::room_voice: the engine failed to start | task_failed']);
    expect(cause('Store display timed out')).toEqual(['pond_server::room_voice: the engine failed to start | task_failed | timed out']);
  });

  it('counts a repeat, whatever ids tell its lines apart', () => {
    const failed = (id: string) => entry({ message: `the task ${id} failed to start` });
    expect(errorLines([failed('a1b2c3'), failed('d4e5f6'), failed('77aa88')])).toEqual(['pond_server::room_voice: the task [hidden] failed to start (x3)']);
  });

  it('lists at most ten, newest first', () => {
    const lines = errorLines(Array.from({ length: 30 }, (_, i) => entry({ source: `pond_core::m${i}` })));
    expect(lines).toHaveLength(10);
    expect(lines[0]).toContain('m0');
  });

  it('still names the module when nothing of the line may be shown', () => {
    expect(errorLines([entry({ message: 'Amina Wanjiku', metadata: 'not json' })])).toEqual(['pond_server::room_voice: [hidden]']);
  });

  it('takes only a module path as a source', () => {
    expect(logSource('giap::trace')).toBe('giap::trace');
    expect(logSource('/Users/amina/x')).toBe(HIDDEN);
    expect(logSource('Amina')).toBe(HIDDEN);
    expect(logSource('kitchen-pond.local')).toBe(HIDDEN);
  });
});
