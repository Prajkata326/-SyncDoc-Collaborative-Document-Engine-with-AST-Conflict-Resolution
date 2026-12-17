# SyncDoc

SyncDoc is Project 2 from the attached project brief: a structured document editor foundation designed for later conflict-free collaboration.

## Foundation included

- React block editor for headings, paragraphs, quotes, and code.
- Block ordering and nesting through parent IDs, with visible indent/outdent controls.
- Express and Mongoose API for creating, reading, and updating documents.
- MongoDB document schemas validate unique block IDs, valid parent references, sibling positions, cycles, and maximum nesting depth. A save hook derives each block's ancestry path.
- Revision checks prevent a stale editor from silently overwriting a newer save.
- Nested AST blocks can be exported as a standalone HTML document from the editor.
- The export renderer emits only known structural elements and HTML-escapes all document text and identifiers, so saved text is never interpreted as markup.
- Local workspace list and document creation flow.

## Start locally

1. From this project folder, install dependencies with `npm install`.
2. Start MongoDB at `mongodb://127.0.0.1:27017`, or copy `apps/api/.env.example` to `apps/api/.env` and set `SYNCDOC_MONGODB_URI`.
3. From this project folder, start the API and web app with `npm run dev`.
4. Open `http://localhost:5174`.

The API listens on `127.0.0.1:4100`. Its health check is `http://127.0.0.1:4100/api/health`.

Create a production build from this project folder with `npm run build`.

## Current boundary

This is a local development foundation. It has no account authentication or access control yet, so the API binds only to the loopback interface. Live multi-user updates, Yjs/WebSocket transport, presence, and operational locking remain the next project phase. The current HTML export accepts plain-text AST nodes and escapes their contents; adding rich HTML or Markdown input will require a maintained HTML sanitizer such as DOMPurify before rendering. Do not expose this prototype to a network until authentication and authorization are added.
