/** Port: where the user's profile text comes from (spec 009). */
export interface ProfileSource {
  load(): Promise<string>;
}
