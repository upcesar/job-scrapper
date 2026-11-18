/** What the e-mails may say about the user (spec 009). Read from data/profile.md. */
export interface Profile {
  skills: string;
  experience: string;
  problems: string;
  city: string;
  country: string;
  timeZone: string;
  signature: string;
}

const SECTIONS = ["Skills", "Experience", "Problems I solve", "Location", "Signature"] as const;
const LOCATION_LINES = { city: "City", country: "Country", timeZone: "Time zone" } as const;

/** Splits the profile on its "## " headings. Throws a message naming the first missing part. */
export function parseProfile(text: string): Profile {
  const found = new Map<string, string>();
  const parts = text.replace(/\r\n/g, "\n").split(/^##\s+(.+?)\s*$/m);
  for (let i = 1; i < parts.length; i += 2) found.set(parts[i]!.toLowerCase(), (parts[i + 1] ?? "").trim());

  const section = (name: (typeof SECTIONS)[number]): string => {
    const value = found.get(name.toLowerCase());
    if (!value) throw new Error(`Profile is missing the "## ${name}" section.`);
    return value;
  };
  const values = Object.fromEntries(SECTIONS.map((name) => [name, section(name)])) as Record<(typeof SECTIONS)[number], string>;

  const locationLine = (label: string): string => {
    const match = values.Location.match(new RegExp(`^${label}:\\s*(.+?)\\s*$`, "im"));
    if (!match) throw new Error(`The "## Location" section needs a "${label}:" line.`);
    return match[1]!;
  };

  return {
    skills: values.Skills,
    experience: values.Experience,
    problems: values["Problems I solve"],
    city: locationLine(LOCATION_LINES.city),
    country: locationLine(LOCATION_LINES.country),
    timeZone: locationLine(LOCATION_LINES.timeZone),
    signature: values.Signature,
  };
}
