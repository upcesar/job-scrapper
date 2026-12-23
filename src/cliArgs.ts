/** Flags that pick what a run does. Modifiers such as --headed are not commands. */
export const COMMAND_FLAGS = [
  "--remove-duplicates",
  "--remove-non-job-offers",
  "--reclassify",
  "--saved-data",
  "--sync-contacts",
  "--contacts",
  "--contact",
  "--post",
  "--mark",
  "--prepare",
  "--review",
  "--approve-all",
  "--send",
  "--outbox",
  "--outbox-resolve",
  "--sent",
  "--test-email",
  "--test-llm",
  "--constraints",
  "--constraint-add",
  "--constraint-set",
  "--direct-link",
] as const;

export type CommandFlag = (typeof COMMAND_FLAGS)[number];

/** Flags that change how a run behaves without picking what it does. */
const MODIFIER_FLAGS: readonly string[] = ["--headed", "--posts", "--success", "--failed"];

const isCommand = (arg: string): arg is CommandFlag => (COMMAND_FLAGS as readonly string[]).includes(arg);

/**
 * The one command in args, or null for a capture run. Throws on an unknown flag, so a typo or a
 * flag from a later phase never falls through to a LinkedIn capture, and when two commands are given.
 */
export function pickCommand(args: readonly string[]): CommandFlag | null {
  const unknown = args.find((arg) => arg.startsWith("--") && !isCommand(arg) && !MODIFIER_FLAGS.includes(arg));
  if (unknown) throw new Error(`Unknown option ${unknown}.`);

  const commands = [...new Set(args.filter(isCommand))];
  if (commands.length > 1) {
    throw new Error(
      `Use one command per run, got: ${commands.join(", ")}. Run them one after another, or use pnpm outreach.`,
    );
  }
  if (args.includes("--posts") && commands[0] !== "--contact") throw new Error(CONTACT_POSTS_USAGE);
  const filters = ["--success", "--failed"].filter((flag) => args.includes(flag));
  // A bare word after --sent (e.g. `--sent failed`) would otherwise be ignored and list everything.
  const badSent = commands[0] === "--sent" && (filters.length > 1 || args.some((arg) => !arg.startsWith("--")));
  if (badSent || (filters.length > 0 && commands[0] !== "--sent")) throw new Error(SENT_USAGE);
  return commands[0] ?? null;
}

/** Drops a bare `--`: pnpm passes it through to the app, and `npm start -- <flag>` is an old npm habit. */
export function withoutSeparator(args: readonly string[]): string[] {
  return args.filter((arg) => arg !== "--");
}

/** The value `offset` places after `flag`, or undefined when it is missing or is itself a flag. */
export function argAfter(args: readonly string[], flag: string, offset = 1): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  const value = args[index + offset];
  return value === undefined || value.startsWith("--") ? undefined : value;
}

/** Arguments that print the help instead of running anything. `?` and `-h` would otherwise be capture keywords. */
const HELP_ARGS: readonly string[] = ["--help", "-h", "?"];

export function wantsHelp(args: readonly string[]): boolean {
  return args.some((arg) => HELP_ARGS.includes(arg));
}

export const CONTACT_USAGE = "Usage: pnpm start --contact <id|email>";
export const POST_USAGE = "Usage: pnpm start --post <id>";
export const SENT_USAGE = "Usage: pnpm start --sent [--success|--failed]";
export const CONTACT_POSTS_USAGE = "Usage: pnpm start --contact <id|email> --posts";

export const CONSTRAINT_ADD_USAGE = 'Usage: pnpm start --constraint-add "<phrase>"';
export const CONSTRAINT_SET_USAGE = "Usage: pnpm start --constraint-set <id> on|off";

/** What `--contact` or `--mark` was given: a whole number is an id, text with an "@" is an address (trimmed, lower-case, like stored ones). */
export function parseContactRef(value: string | undefined, usage: string = CONTACT_USAGE): { id: number } | { email: string } {
  const text = value?.trim() ?? "";
  if (/^\d+$/.test(text) && Number(text) > 0) return { id: Number(text) };
  if (text.includes("@") && !/\s/.test(text)) return { email: text.toLowerCase() };
  throw new Error(usage);
}

export const HELP_TEXT = `Usage: pnpm start [command] [arguments]
Each run does one command. With no command, it captures LinkedIn posts.

Capture
  pnpm start                               capture posts for ".NET contracts"
  pnpm start "<keywords>"                  capture posts for other keywords
  pnpm start --headed ["<keywords>"]       same, in a visible window (needed to sign in)

One post
  pnpm start -- --direct-link "<post link>"  read, draft, review and send the CV for one post (need .env)
                                           add --headed to sign in

Stored posts
  pnpm start --saved-data                  list every saved job offer
  pnpm start --remove-duplicates           delete copies of the same post, keeping the earliest
  pnpm start --remove-non-job-offers       delete posts the job-offer rule rejects
  pnpm start --reclassify                  re-apply the job-offer rule to the stored posts

Constraints (phrases that mark a post as not remote)
  pnpm start --constraints                 list them, with where each came from
  pnpm start --constraint-add "<phrase>"   block posts that hold this phrase
  pnpm start --constraint-set <id> on|off  turn one on or off; off lets its posts be judged again

Contacts
  pnpm start --sync-contacts              one contact per e-mail address in the saved offers
  pnpm start --contacts [status]           list contacts, optionally only one status
  pnpm start --contact <id|email>          one contact, by id or e-mail address: its posts and status history
  pnpm start --contact <id|email> --posts  that contact's posts as a table: id, date and first words
  pnpm start --post <id>                   one post in detail: author, date, contacts and the full text
  pnpm start --mark <id|email> <status> ["note"]  change a contact's status

Drafts (need .env)
  pnpm start --test-llm                    send the AI a greeting, to check LLM_PROVIDER, LLM_MODEL and LLM_API_KEY
  pnpm start --prepare                     sync contacts, draft new e-mails and refresh unsent drafts
  pnpm start --review                      approve, edit, skip or never each draft
  pnpm start --approve-all                 approve every draft as written (drafts with warnings stay for --review)

Sending (need .env)
  pnpm start --test-email <address>        one test e-mail to yourself, to check SPF, DKIM and DMARC
  pnpm start --send                        send the approved e-mails, paced and capped
  pnpm start --outbox                      what is waiting, stuck or failed
  pnpm start --outbox-resolve <id> sent|retry  settle a stuck or failed e-mail
  pnpm start --sent [--success|--failed]   e-mails sent and failed, or only one kind
  pnpm outreach                            prepare, review, then send

Help
  pnpm start --help  (or -h, or ?)         show this list

Settings: LOG_LEVEL=debug for more detail, DB_PATH to use another database. See README.md.`;
