// Fixed phrases only: no arbitrary text or client-supplied seat identities.
export const STAMPS = {
  hello: '你好！',
  hurry: '快點啦～',
  nice: '好牌！',
  careful: '別放槍！',
  thanks: '謝謝老闆',
  close: '差一張！',
  respect: '承讓了',
  again: '再來一局！',
} as const;

export type StampId = keyof typeof STAMPS;
export const STAMP_COOLDOWN_MS = 2500;
export const STAMP_DISPLAY_MS = 2000;

export function isStampId(value: unknown): value is StampId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(STAMPS, value);
}
