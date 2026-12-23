import { test } from "node:test";
import assert from "node:assert/strict";
import { Contact } from "../domain/Contact.js";
import { Post } from "../domain/Post.js";
import type { ContactRepository, StoredContact } from "./ContactRepository.js";
import { GetPostDetail } from "./GetPostDetail.js";
import type { PostRepository, StoredPost } from "./PostRepository.js";

const notUsed = async (): Promise<never> => {
  throw new Error("not used");
};

const post = Post.create({ source: "linkedin", externalId: "p", body: "Hiring: .NET developer. Location: Remote." });

function posts(stored: StoredPost[]): PostRepository {
  return {
    findById: async (id) => stored.find((row) => row.id === id) ?? null,
    findAllWithIds: notUsed,
    setAiRemote: notUsed,
    save: notUsed,
    findCopy: notUsed,
    search: notUsed,
    findAll: notUsed,
    removeNearDuplicates: notUsed,
    reclassify: notUsed,
    removeNonJobOffers: notUsed,
  } as PostRepository;
}

function contacts(byPost: Record<number, StoredContact[]>): ContactRepository {
  return { findByPostId: async (postId: number) => byPost[postId] ?? [] } as unknown as ContactRepository;
}

const stored = (id: number, email: string, name: string | null): StoredContact => ({
  id,
  contact: Contact.create({ email, name }),
  posts: [],
  updatedAt: new Date(0),
});

test("joins a post with the contacts found in it", async () => {
  const useCase = new GetPostDetail(
    posts([{ id: 7, post, aiRemote: null }]),
    contacts({ 7: [stored(1, "a@acme.io", "Ann"), stored(2, "b@acme.io", null)] }),
  );

  assert.deepEqual(await useCase.execute(7), {
    id: 7,
    post,
    contacts: [
      { id: 1, name: "Ann", email: "a@acme.io" },
      { id: 2, name: null, email: "b@acme.io" },
    ],
  });
});

test("a post without contacts has an empty list", async () => {
  const detail = await new GetPostDetail(posts([{ id: 7, post, aiRemote: null }]), contacts({})).execute(7);
  assert.deepEqual(detail?.contacts, []);
});

test("an unknown post gives null and does not look for contacts", async () => {
  const useCase = new GetPostDetail(posts([]), { findByPostId: notUsed } as unknown as ContactRepository);
  assert.equal(await useCase.execute(99), null);
});
