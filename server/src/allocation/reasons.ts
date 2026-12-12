export function formatRejectionReason(name: string, reason: string): string {
  return reason.includes(name) ? reason : `${name}: ${reason}`;
}
