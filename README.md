# SyncDoc

SyncDoc is a collaborative document editor built with React, TypeScript, Express, MongoDB and Yjs. Documents contain nested heading, paragraph, quote and code blocks.

## Getting started

1. Install Node.js 20 or newer and start MongoDB.
2. Run `npm install` from the repository root.
3. Copy `apps/api/.env.example` to `apps/api/.env` if you need to change the default database URI or ports.
4. Run `npm run dev` and open `http://127.0.0.1:5174`.

The API runs on `http://127.0.0.1:4100` by default. The Vite development server forwards API and collaboration connections to it.

## Collaborating

Use the sidebar filter to narrow the document list. Choose **Find** or press Ctrl+F (Command+F on macOS) to search the open document's title and blocks. Use the arrows, Enter, or F3 to move between matches. Shift reverses the direction and Escape closes Find.

Choose **Outline** to jump to any block. Use **Collapse** and **Expand** on a parent block to hide or show its children. The outline also offers **Collapse all** and **Expand all**. Finding a match or selecting an outline entry opens its collapsed ancestors automatically. Folding is local to your tab.

Choose **Version history** after a document has saved to preview previous revisions. Select a revision and confirm **Restore this version** to apply it for all connected editors. SyncDoc retains up to 20 previous saved revisions going forward. Older saves from before this feature are unavailable.

Choose **Compare revisions** in Version history to select two saved revisions side by side. Removed text is shown in red and added text in green. Changed blocks include changes to their type or position.

Use the **×** beside a document in the sidebar to delete it. SyncDoc asks for confirmation because deletion removes the document for all connected editors.

Create a document, then open it in a second browser tab. Edits to text, titles and block structure synchronize between tabs. The editor shows connected editors, the block each editor is using and a preview of their cursor or selection. Changes save automatically after a short delay. **Save now** requests an immediate save. The HTML and PDF controls download the last saved version.

## How it works

- The document API creates and lists documents. MongoDB validates block relationships and stores a readable snapshot.
- Each open document has a Yjs replica on the server and in each browser. Text changes use Yjs text operations. Block metadata is stored in shared maps.
- A WebSocket carries JSON messages containing encoded Yjs updates and temporary editor presence. Relative positions keep cursor previews aligned as text changes.
- The server merges updates and saves the Yjs state alongside the document snapshot. On reconnect, the browser sends its current state to recover changes still held in that tab.
- Concurrent block moves can create cycles or refer to deleted parents. The editor and server use the same projection rules to display those blocks at the root.
- HTML and PDF export preserve block order and nesting. HTML export renders known block types and escapes text and identifiers. PDF export uses the standard PDF fonts, which have limited coverage for some languages.

The collaboration rooms run in one API process. Restarting the API reloads saved Yjs state from MongoDB. Changes still waiting for a save may be lost if the process stops abruptly. Presence is temporary and editor names last for the current room session.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the API and web editor |
| `npm run typecheck` | Check TypeScript in both workspaces |
| `npm test` | Exercise concurrent edits and block moves |
| `npm run build` | Build the API and web editor |

## Project layout

- `apps/api/src/documents` contains the MongoDB model, document routes and export renderers.
- `apps/api/src/collaboration` contains the document projection and WebSocket rooms.
- `apps/web/src/collaboration` contains the matching document projection and browser connection.
- `apps/api/test` contains collaboration tests.

The document projection is maintained in both workspaces. Keep the two copies in sync when changing the block format.
