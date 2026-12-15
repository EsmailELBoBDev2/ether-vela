export const NEXT_CONFIRM_MS = 3000;

export interface NextConfirmation {
  key: string;
  deadline: number;
}

export function confirmNext(previous: NextConfirmation | null, key: string, now: number): NextConfirmation | null {
  return previous?.key === key && now < previous.deadline ? null : { key, deadline: now + NEXT_CONFIRM_MS };
}
