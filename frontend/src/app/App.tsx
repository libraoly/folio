import { onSettled, Show } from "solid-js";
import { TokenGallery } from "@/devtools/TokenGallery";
import { setPredecodeTargets } from "@/features/grid/thumbCache";
import {
  createLibraryStore,
  createWorkspaceStore,
  LibraryContext,
  WorkspaceContext,
} from "@/stores";
import { AppShell } from "./AppShell";
import { attachGlobalShortcuts } from "./shortcuts";

export default function App() {
  const workspace = createWorkspaceStore();
  const library = createLibraryStore({
    onViewWillChange: () => setPredecodeTargets([]),
    onViewReset: () => {
      workspace.setSelectedAssetId(null);
      workspace.setGridScrolled(false);
    },
  });

  onSettled(() => {
    const stopWorkspace = workspace.start();
    const stopLibrary = library.start();
    const stopShortcuts = attachGlobalShortcuts(workspace);

    return () => {
      stopShortcuts();
      stopLibrary();
      stopWorkspace();
    };
  });

  return (
    <WorkspaceContext value={workspace}>
      <LibraryContext value={library}>
        <Show
          when={!workspace.showGallery()}
          fallback={
            <TokenGallery
              mode={workspace.mode()}
              onToggleMode={workspace.toggleMode}
              onBack={() => workspace.setShowGallery(false)}
            />
          }
        >
          <AppShell />
        </Show>
      </LibraryContext>
    </WorkspaceContext>
  );
}
