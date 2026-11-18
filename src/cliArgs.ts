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
  "--send",
  "--outbox",
  "--outbox-resolve",
  "--test-email",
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
