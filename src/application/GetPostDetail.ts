import type { PostDetail } from "../domain/formatPostDetail.js";
import type { ContactRepository } from "./ContactRepository.js";
import type { PostRepository } from "./PostRepository.js";

/** Use case: one stored post with the contacts found in it (spec 014). Null when there is no such post. */
export class GetPostDetail {
  constructor(
    private readonly posts: PostRepository,
    private readonly contacts: ContactRepository,
  ) {}

  async execute(id: number): Promise<PostDetail | null> {
    const stored = await this.posts.findById(id);
    if (!stored) return null;

    const linked = await this.contacts.findByPostId(id);
    return {
      id: stored.id,
      post: stored.post,
      contacts: linked.map((found) => ({ id: found.id, name: found.contact.name, email: found.contact.email })),
    };
  }
}
