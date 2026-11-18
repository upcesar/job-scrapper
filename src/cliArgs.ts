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
] as const;

export type CommandFlag = (typeof COMMAND_FLAGS)[number];

const isCommand = (arg: string): arg is CommandFlag => (COMMAND_FLAGS as readonly string[]).includes(arg);

/** The one command in args, or null for a capture run. Throws when two different commands are given. */
export function pickCommand(args: readonly string[]): CommandFlag | null {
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
