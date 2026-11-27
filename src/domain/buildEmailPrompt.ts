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
- Step 1, work mode. Decide whether the post offers the role fully remotely, and put the answer in fullyRemote. A "remote or hybrid" role counts. On-site, hybrid-only and partly remote roles, roles that require presence somewhere, and "remote" used about something else (such as remote teams in an office job) do not count.
- If fullyRemote is false, put in blockingPhrase words copied exactly from the post, 2 to 8 words, that state the on-site, hybrid or presence requirement, such as the days on site. Never just a city or a job title. Then leave needs, matches, subject and body empty, and stop. If it is true, leave blockingPhrase empty.
- Step 2, read the post (the job description) closely. Put its two or three key needs in needs: the stack, the domain, the main problem or responsibility, and any named product, project or constraint. Use the post's own terms for them, so the e-mail could not be sent unchanged to a different post.
- Step 3, put in matches the work in the resume that answers each need. Step 4, write the e-mail from those needs and matches.
- Say the post asks for something only when the post's own text says so. Never infer a requirement, a project or a problem from the job title. When the post says little, claim less and tie the e-mail only to what it does say.
- Name a technology at an employer only where the resume lists it for that employer. A skill the resume lists without an employer is one of the sender's skills in general.
- Cover each main required skill of the post that the resume shows anywhere, such as the frontend framework of a full-stack role.
- Pick the resume facts that answer those needs. Do not list the whole career.
- Mention one specific detail from the post (a technology, a goal, a product or a constraint) to show it was read. Never quote long passages.
- If the post asks for something the resume does not show, leave it out. Do not claim it, and do not apologize for it.
- Speak in problems solved, not in years of experience. Do not open with a count of years, and do not say "X years of experience".
- Open with the resume work that best answers the post's most important need. It may come from any employer in the resume, not the most recent one by default. Word the opening, the link to the post and the closing question for this post, and describe the work in terms of its needs instead of copying the resume's sentences.
- Include one sentence, worded afresh for this post, saying the sender has been working 100% remotely and successfully with a client, based on the remote contract in the resume. The sentence must say the work has been successful. State no duration the resume does not show.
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

Reply with JSON only, in this shape: {"fullyRemote": true, "blockingPhrase": "", "needs": ["..."], "matches": ["..."], "subject": "...", "body": "..."}. Use \\n for line breaks inside the body.`;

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
