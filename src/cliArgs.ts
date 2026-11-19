/** Flags that pick what a run does. Modifiers such as --headed are not commands. */
export const COMMAND_FLAGS = [
  "--remove-duplicates",
  "--remove-non-job-offers",
  "--reclassify",
  "--saved-data",
  "--sync-contacts",
  "--contacts",
  "--contact",
  "--mark",
  "--prepare",
  "--review",
  "--approve-all",
  "--send",
  "--outbox",
  "--outbox-resolve",
  "--test-email",
  "--test-llm",
] as const;

export type CommandFlag = (typeof COMMAND_FLAGS)[number];

/** Flags that change how a run behaves without picking what it does. */
const MODIFIER_FLAGS: readonly string[] = ["--headed"];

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
      `Use one command per run, got: ${commands.join(", ")}. Run them one after another, or use npm run outreach.`,
    );
  }
  return commands[0] ?? null;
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

export const HELP_TEXT = `Usage: npm start -- [command] [arguments]
Each run does one command. With no command, it captures LinkedIn posts.

Capture
  npm start                                capture posts for ".NET contracts"
  npm start -- "<keywords>"                capture posts for other keywords
  npm start -- --headed ["<keywords>"]     same, in a visible window (needed to sign in)

Stored posts
  npm start -- --saved-data                list every saved job offer
  npm start -- --remove-duplicates         delete copies of the same post, keeping the earliest
  npm start -- --remove-non-job-offers     delete posts the job-offer rule rejects
  npm start -- --reclassify                re-apply the job-offer rule to the stored posts

Contacts
  npm start -- --sync-contacts             one contact per e-mail address in the saved offers
  npm start -- --contacts [status]         list contacts, optionally only one status
  npm start -- --contact <id>              one contact: its posts and status history
  npm start -- --mark <id> <status> ["note"]  change a contact's status

Drafts (need .env)
  npm start -- --test-llm                  send the AI a greeting, to check LLM_PROVIDER, LLM_MODEL and LLM_API_KEY
  npm start -- --prepare                   sync contacts, then have the AI draft an e-mail for each new one
  npm start -- --review                    approve, edit, skip or never each draft
  npm start -- --approve-all               approve every draft as written (drafts with warnings stay for --review)

Sending (need .env)
  npm start -- --test-email <address>      one test e-mail to yourself, to check SPF, DKIM and DMARC
  npm start -- --send                      send the approved e-mails, paced and capped
  npm start -- --outbox                    what is waiting, stuck or failed
  npm start -- --outbox-resolve <id> sent|retry  settle a stuck or failed e-mail
  npm run outreach                         prepare, review, then send

Help
  npm start -- --help   (or -h, or ?)      show this list

Settings: LOG_LEVEL=debug for more detail, DB_PATH to use another database. See README.md.`;
