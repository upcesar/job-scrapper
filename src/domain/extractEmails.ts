const ADDRESS = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/g;
const NO_REPLY = /^no-?reply$/;
/** Retina image names such as logo@2x.png look like addresses. */
const IMAGE_SUFFIX = /\.(?:png|jpe?g|gif|svg|webp)$/;

/** The post text with every address replaced, so it can be shared without them (spec 009). */
export function removeEmails(body: string): string {
  return body.normalize("NFKC").replace(new RegExp(ADDRESS.source, "gi"), "(address removed)");
}

/** E-mail addresses in a post, lowercased, without duplicates, in the order they appear (spec 008). */
export function extractEmails(body: string): string[] {
  const text = body.normalize("NFKC").toLowerCase();
  const found = (text.match(ADDRESS) ?? []).filter(
    (address) => !NO_REPLY.test(address.split("@")[0] ?? "") && !IMAGE_SUFFIX.test(address),
  );
  return [...new Set(found)];
}
