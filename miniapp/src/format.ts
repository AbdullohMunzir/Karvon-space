export function formatUZS(n: number): string {
  return `${Math.trunc(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ")} so‘m`;
}

export const STATUS_LABEL: Record<string, string> = {
  pending: "Kutilmoqda",
  approved: "Tasdiqlangan",
  rejected: "Rad etilgan",
  reassigned: "Zaxiraga o‘tdi",
};
