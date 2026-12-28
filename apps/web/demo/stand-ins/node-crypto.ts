/** Stand-in for node:crypto in the demo. Only random ids are needed; sign-in with Google is not part of it. */
export const randomBytes = (size: number) => ({
  toString: (_encoding?: string) => [...crypto.getRandomValues(new Uint8Array(size))].map((b) => b.toString(16).padStart(2, '0')).join(''),
});
export const randomUUID = () => crypto.randomUUID();
const notInDemo = (): never => {
  throw new Error('Not available in the demo');
};
export const createHmac = notInDemo;
export const timingSafeEqual = notInDemo;
