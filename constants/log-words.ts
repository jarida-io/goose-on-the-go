/**
 * The words an error from the Pond may keep in a public report (`models/log-mask.ts`); every other
 * word is hidden. Taken from the wording of the Pond's own `warn!` and `error!` lines and of the
 * libraries under it. Left out on purpose: words that are also names (will, mark, max, memory) and
 * words from a home (kitchen, room, light, doctor), because a log line cannot say which one it meant.
 * A new word must pass the names in `models/__tests__/log-mask.test.ts`.
 */

const FIXED_WORDS = `
a able aborted about accept accepted access across action active adapter address after again agent alert all
allocate allocation allowed already an and another answer answered any are argument arguments as at
attempt attempts audio audit authentication authority auto available back backend background backing
bad be because been before being below bind binding block blocked blocking body boundary broken
browser budget buffer build builtin bus but by bytes
cache cached calendar call caller can cancelled cannot capacity capture cart catalog catalogue cause
certificate change changed channel char character chars check checksum classifier cleanup client clock
close closed code column command commit compaction complete completed config configuration configured
conflict connect connected connecting connection connections constraint consumer context control
controller conversation coordinator copy corrupt could couldn't count cpu crashed create created
credentials current
data database deadline decode decoding decrypt default delete deleted denied dependency deserialize
detector device devices did didn't different digest directory disabled disconnected discovery disk
dispatch display do does doesn't download downloaded dropped dropping duplicate during
ear early either embedding empty enabled encode encoder encoding end ended endpoint engine enough enroll
enrollment entry eof error errors event events exceeded exceeds execute exhausted exist existing exists
exit exited expected expired extension extensions extraction
fail failed failing failure fallback falling feature fetch fetched field fields file files finished
first flush for foreign format forwarding found frame free from full function
gateway gave generation get giap give gone goose got gpu
had handle handler handshake has have header headers health heartbeat held helper hidden history hook
hooks host http
id identity idle if ignored ignoring image in incomplete index inference init initialize initialized input
inside install installed instance instead interface internal interrupted into invalid is isn't issue it
item items its
jobs join json
keep keeping kept kernel key keys kind
lagged late layer length library limit line list listen listener listening load loaded loader loading
local lock locked log logs loop lost
machine malformed many match matter maximum media mesh message messages metadata method
microphone migration min minimum mismatch missing model models module mount more moved must mutex
name native need needed needs negative network never new next no non none not nothing notification
notifications null number
of offline offset old on once one only onto open opened operation or other out output over overflow own
owner
packet pair paired pairing panic panicked parameter parse parser parsing partial pass passed path payload
peer pending permission permitted persist persisted pipe plugin poisoned policy poll pond pool port
precondition prefill prepare prepared prevented previous primary process processing produced
profile prompt protocol provider proxy prune push
query queue queued
raised range rate raw reach reached read reader reading ready receive received receiver recipe
recognition reconnect reconnecting record recovered recovery refresh refused refusing register registered
registration registry rejected relay release released reload reminder remote remove removed replaced
reply request requested required reset resolution resolve resource response restart restarted restarting
restore result resume retried retry retrying return returned revoked role rollback route row rows
rule rules run runner running runtime
sample sampling save saved schedule scheduled scheduler schema search seconds secure segment send sender
sending sensor sent serialize server service session sessions set setting settings setup shape shard
shut shutdown signal signature silent since size skipped skipping slot snapshot socket some source
spawn speaker speech spent stale start started starting startup state statement status step still stop
stopped stopping storage store stored stream streaming string stuck subscriber succeeded such supervisor
support supported sync syntax system
table target task tasks temporary terminated than that the their them then there these they thread
threads threshold through tier time timed timeout timestamp to token tokens told too tool tools
trailing transaction transcribe transcription transport tried truncated try trying tunnel turn type
unable unauthorized unavailable under undefined unexpected unique unit unknown unloaded unreachable
unreadable unrecognised unrecognized unsupported until unusable up update updated upgrade upstream usable
usage use used user using utf
valid validation value values variant vector version via violation vision voice
wait waited waiting wake was wasn't watch watcher when where which while whisper with within without
worker workers would write writer writing written wrong
yet zero
`;

export const LOG_WORDS: ReadonlySet<string> = new Set(FIXED_WORDS.trim().split(/\s+/));

/** Names of parts and formats, kept only in exactly this spelling. */
export const LOG_NAMES: ReadonlySet<string> = new Set(
  `API BLE Bluetooth CPU CUDA DB DNS EOF GGUF GIAP GPU Goose GooseAdapter HMAC HTTP HTTPS IO JSON Kokoro
  LAN LLM LiteRT MCP Matter Metal ONNX OAuth OK OOM Ollama POST GET PUT DELETE PIN Pond QR SQL SQLite SSE
  TCP TLS TTS UDP URL UTC UTF VAD WAV WebGPU Whisper YAML llama mDNS onnxruntime rustls sqlite sqlx tokio
  tls tts vad`
    .trim()
    .split(/\s+/),
);

/**
 * The faults a report may name when they come after a colon, where the Pond puts whatever it was
 * given: only the wording here is written out, never the text it was found in.
 */
/* eslint-disable i18next/no-literal-string -- the Pond's own log wording, kept in English for whoever reads the issue */
export const KNOWN_FAULTS: readonly (readonly [RegExp, string])[] = [
  [/\bconnection refused\b/i, 'connection refused'],
  [/\bconnection reset\b/i, 'connection reset'],
  [/\bconnection aborted\b/i, 'connection aborted'],
  [/\bconnection closed\b/i, 'connection closed'],
  [/\bbroken pipe\b/i, 'broken pipe'],
  [/\b(?:timed out|time-?out|deadline has elapsed)\b/i, 'timed out'],
  [/\b(?:no route to host|host is unreachable|network is unreachable)\b/i, 'network unreachable'],
  [/\b(?:dns error|failed to lookup address|name or service not known)\b/i, 'address lookup failed'],
  [/\baddress already in use\b/i, 'address already in use'],
  [/\bcertificate\b.*\bexpired\b/i, 'certificate expired'],
  [/\b(?:invalid peer certificate|unknown ?issuer|self.signed certificate)\b/i, 'certificate not trusted'],
  [/\bhandshake (?:failure|failed)\b/i, 'handshake failed'],
  [/\bpermission denied\b/i, 'permission denied'],
  [/\bno such file or directory\b/i, 'no such file or directory'],
  [/\bno space left on device\b/i, 'no space left on device'],
  [/\bread-only file system\b/i, 'read-only file system'],
  [/\btoo many open files\b/i, 'too many open files'],
  [/\bdevice or resource busy\b/i, 'device or resource busy'],
  [/\b(?:cannot allocate memory|out of memory|failed to allocate)\b/i, 'out of memory'],
  [/\bdatabase is locked\b/i, 'database is locked'],
  [/\bdisk image is malformed\b/i, 'database is malformed'],
  [/\bdisk i\/o error\b/i, 'disk I/O error'],
  [/\bno such table\b/i, 'no such table'],
  [/\bno such column\b/i, 'no such column'],
  [/\b(?:unique|foreign key|not null|check) constraint failed\b/i, 'database constraint failed'],
  [/\b(?:eof while parsing|unexpected (?:eof|end of file|end of input))\b/i, 'data ended early'],
  [/\b(?:missing field|unknown field|unknown variant|invalid type|expected value at)\b/i, 'data in an unexpected shape'],
  [/\bchannel closed\b/i, 'channel closed'],
  [/\bpanicked\b/i, 'panicked'],
  [/\btoo many requests\b/i, 'too many requests'],
  [/\bunauthori[sz]ed\b/i, 'unauthorized'],
  [/\bforbidden\b/i, 'forbidden'],
  [/\bbad gateway\b/i, 'bad gateway'],
  [/\bservice unavailable\b/i, 'service unavailable'],
  [/\binternal server error\b/i, 'internal server error'],
  [/\bnot found\b/i, 'not found'],
];
/* eslint-enable i18next/no-literal-string */
