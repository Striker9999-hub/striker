export interface SenderRef {
  url: string;
  secret: string;
  accountId?: string;
}
export function bounceAccountProblem(main: SenderRef | null, test: SenderRef | null): string | null;
