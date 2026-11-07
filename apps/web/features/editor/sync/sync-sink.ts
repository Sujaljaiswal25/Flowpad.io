import type { EditorStoreApi } from "../store/editor-store";
import type { SyncSink } from "@/shared/sync/sync-adapter";

/** The store as a SyncSink: an adapter can apply remote changes but never commit. */
export function createSyncSink(store: EditorStoreApi): SyncSink {
  return {
    applyRemoteElements: (elements) => store.getState().applyRemoteElements(elements),
    getElements: () => store.getState().elements,
    replaceElements: (elements) => store.getState().replaceElements(elements),
    setRole: (role) => store.getState().setRole(role),
    setCollaborators: (collaborators) => store.getState().setCollaborators(collaborators),
    updateCursors: (patch) => store.getState().updateRemoteCursors(patch),
    clearCursors: () => store.getState().clearRemoteCursors(),
  };
}
