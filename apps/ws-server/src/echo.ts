// Temporary echo handler until the real message protocol (LLD 6) is built.
export function echo(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text));
  } catch {
    return JSON.stringify({
      type: "error",
      payload: { code: "VALIDATION_ERROR", message: "Message must be valid JSON" },
    });
  }
}
