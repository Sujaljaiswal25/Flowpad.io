import type { CanvasElement } from "../elements/element.js";

// Merge rule, LLD section 3.2. Used by both the web client and the WS server.

/**
 * True if `incoming` should replace `local`. Higher version wins; on equal versions the
 * lower versionNonce wins. Tombstones (isDeleted) follow the same rule.
 *
 * Two updates with the same version and the same versionNonce are treated as identical
 * (the first one kept). Nonces are random, so this does not happen in practice.
 */
export function shouldAccept(local: CanvasElement | undefined, incoming: CanvasElement): boolean {
  if (!local) return true;
  if (incoming.version !== local.version) return incoming.version > local.version;
  return incoming.versionNonce < local.versionNonce; // deterministic tie-break
}

export interface MergeResult {
  /** A new map with the accepted elements applied. The input map is not changed. */
  elements: Map<string, CanvasElement>;
  /** Incoming elements that won. The server broadcasts these to the other clients. */
  accepted: CanvasElement[];
  /** Local elements that beat a stale incoming one. The server sends these back to the sender. */
  rejected: CanvasElement[];
}

export function mergeElements(
  current: ReadonlyMap<string, CanvasElement>,
  incoming: readonly CanvasElement[],
): MergeResult {
  const elements = new Map(current);
  const accepted: CanvasElement[] = [];
  const rejected: CanvasElement[] = [];

  for (const element of incoming) {
    const local = elements.get(element.id);
    if (shouldAccept(local, element)) {
      elements.set(element.id, element);
      accepted.push(element);
    } else if (local) {
      rejected.push(local);
    }
  }

  return { elements, accepted, rejected };
}
