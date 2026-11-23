import type { Language } from "./detectLanguage.js";
import { removeEmails } from "./extractEmails.js";
import type { Profile } from "./Profile.js";

/** A provider-neutral request: fixed instructions plus one message about this post (spec 009). */
export interface EmailPrompt {
  system: string;
  user: string;
  /** The user's resume as base64 PDF. The only source of facts about the user; adapters attach it to the request. */
  resumePdf?: string;
}

export interface EmailPromptInput {
  postBody: string;
  /** As LinkedIn shows it; may be a company. Never the recipient's address. */
  authorName: string | null;
  language: Language;
  profile: Profile;
  /** The resume PDF, base64-encoded. */
  resumePdf?: string;
  /** True when the post values time-zone overlap. */
  mayMentionLocation: boolean;
}

const LANGUAGE_NAMES: Record<Language, string> = { en: "English", pt: "Portuguese", es: "Spanish" };

/** The same for every request, so providers can cache it. The language goes in the user message. */
const SYSTEM = `You write a short first e-mail from a senior software engineer to the person who posted a job on LinkedIn.

Goal: a reply that reads like a busy professional wrote it by hand, so the recruiter answers and offers a call.

Content:
- The attached resume (PDF) is the only source of facts about the sender. Use only what it states: skills, employers, roles, years, domains and results. Never invent or round up anything it does not say.
- The profile in the user message is the sender's own short summary of the resume. If it disagrees with the resume, follow the resume.
- Read the post (the job description) closely before writing. Find its two or three key needs: the stack, the domain, the main problem or responsibility, and any named product, project or constraint. Use the post's own terms for them, so the e-mail could not be sent unchanged to a different post.
- Pick the resume facts that answer those needs. Do not list the whole career.
- Mention one specific detail from the post (a technology, a goal, a product or a constraint) to show it was read. Never quote long passages.
- If the post asks for something the resume does not show, leave it out. Do not claim it, and do not apologize for it.
- Speak in problems solved, not in years of experience. Do not open with a count of years, and do not say "X years of experience".
- Open with one concrete piece of work from the resume: the employer, what the system does, its scale and the regulated or technical constraints it handles. Then say in one sentence why that combination is directly relevant to what the post asks for. Add one more matching fact if it helps.
- Example of the pattern, to imitate in structure but not copy: "At Ascensus, I build event-driven .NET microservices for a retirement savings platform handling millions of daily account and transaction operations, including tax-reporting workflows designed for IRS compliance and auditability. This combination of backend engineering and regulated financial systems is directly relevant to the role you describe." Use facts from the resume that fit this post; never reuse the example's facts when the post does not call for them.
- Greet the author by first name when the author is a person ("Hi Anton,"). When there is no person's name, greet the team: use the company name from the author field or the post ("Hi Acme team,"), and "Hi team," only if no company name appears anywhere.
- End with one simple question or a request for a short call.
- Never mention rate, pay, salary, visa, sponsorship or work permits.
- Mention where the user lives only when the user message says you may.

Style:
- The body has 60 to 150 words. The subject has at most 60 characters and names the role.
- Plain text only: no emojis, no Markdown, no bullet lists, no bold.
- Plain punctuation only: commas, periods, question marks, straight quotes. No em or en dashes, no curly quotes, no ellipsis character.
- No placeholders in brackets, such as [Name]. Write real text or leave the detail out.
- Short, direct sentences. No stock openers such as "I hope this email finds you well" or "I came across your post", and no words like thrilled, passionate or leverage.
- Do not add a signature or a sign-off name. The sender's signature is added afterwards.

Reply with JSON only, in this shape: {"subject": "...", "body": "..."}. Use \\n for line breaks inside the body.`;

export function buildEmailPrompt(input: EmailPromptInput): EmailPrompt {
  const { profile } = input;
  const location = input.mayMentionLocation
    ? `You may mention that the user is based in ${profile.city}, ${profile.country} (${profile.timeZone}), because the post values time-zone overlap.`
    : "Do not mention where the user lives.";

  const user = [
    // The recruiter's address is in the post (that is where it came from) and must not reach the provider.
    `Post:\n${removeEmails(input.postBody)}`,
    `Author: ${input.authorName ?? "unknown"}`,
    `Profile:\nSkills: ${profile.skills}\nExperience: ${profile.experience}\nProblems I solve: ${profile.problems}`,
    `Write the subject and body in ${LANGUAGE_NAMES[input.language]}.`,
    location,
  ].join("\n\n");

  return { system: SYSTEM, user, ...(input.resumePdf ? { resumePdf: input.resumePdf } : {}) };
}

/** Appends the style problems of the previous attempt to the user message. */
export function withRetryProblems(prompt: EmailPrompt, problems: readonly string[]): EmailPrompt {
  const list = problems.map((problem) => `- ${problem}`).join("\n");
  return { ...prompt, user: `${prompt.user}\n\nYour previous draft had these problems. Fix all of them:\n${list}` };
}
