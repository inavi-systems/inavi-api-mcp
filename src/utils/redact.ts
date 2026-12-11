/** Shortens a subject (`sub`) for logs: enough to correlate lines, not the full identifier. */
export function maskSubject(subject: string): string {
  return subject.slice(0, 8);
}
