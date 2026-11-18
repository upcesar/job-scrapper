/** Time and chance, injected so the sending loop can be tested without waiting (spec 010). */
export type Clock = () => Date;
export type Sleep = (ms: number) => Promise<void>;
export type Random = () => number;
