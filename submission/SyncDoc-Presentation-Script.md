# SyncDoc Presentation and Demo Script

## Presentation

### Slide 1 — Introduction
Hello everyone. My project is SyncDoc, a collaborative document editor. It lets multiple editors work on the same structured document and see changes live.

### Slide 2 — Problem and goal
When two people edit separate copies of a document, one save can overwrite the other's work. SyncDoc uses shared document state to merge changes and shows where other editors are working.

### Slide 3 — Architecture
The browser runs a React editor and a Yjs replica. A WebSocket connects it to the Express API, which manages the document room. MongoDB stores the merged document and Yjs state.

### Slide 4 — Document structure
Each document contains blocks such as headings, paragraphs, quotes and code. Each block has an ID, a parent and a position. These relationships let the editor display nested content.

### Slide 5 — Live changes
When I type, Yjs records the change in my local replica. The server receives the update and forwards it to the other editors. It saves the merged state to MongoDB.

### Slide 6 — Presence and export
The editor shows connected sessions and previews their cursor or selection. Once the document is saved, I can download it as HTML or PDF.

### Slide 7 — Verification
The automated checks covered concurrent text edits, block additions, conflicting moves and paginated PDF output. The production build passed. A local two-editor check also verified the merged MongoDB snapshot and PDF download.

### Slide 8 — Demonstration and limits
I will show two editor sessions working on the same document. The current room service runs in one API process. Future work includes support for multiple API processes and broader load testing.

## Live demo

1. Start MongoDB, then run `npm run dev` from the SyncDoc project folder.
2. Open `http://127.0.0.1:5174` in two browser tabs or windows.
3. Select the same document in both. Place the windows side by side if possible.
4. In the first window, add a Text block and type “Project notes from editor one.”
5. In the second window, add a Code block and type `console.log("Hello SyncDoc");`.
6. Point out the updates and editor presence. Edit text in one window and watch it appear in the other.
7. Wait for “Live · saved”, then download the PDF. Refresh a tab to show that the content persists.

## Before presenting

- Open the slides and prepare a document in both windows.
- Check that MongoDB and the development server are running.
- If the live demo fails, show the architecture slide and explain the verified two-editor test.
- Keep the report and PDF export available for questions.

## Common questions

**What is Yjs?** A library for merging changes to shared data structures.

**What is an AST here?** The document's structured blocks and their parent relationships.

**What happens after reconnecting?** The browser sends the state it still holds to the room, which merges it with the server state.

**What are the current limits?** Rooms run in one API process, unsaved changes can be lost if it stops abruptly, and standard PDF fonts have limited language coverage.
