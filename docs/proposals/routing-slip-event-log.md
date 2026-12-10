# Proposal: an event log for the routing slip

Status: approved by the owner on 2026-12-09, with the decisions at the end of this document. This document does not change the v1 spec.

## Problem

The Document screen shows a routing slip: the steps that a scan went through, and the step that sent it out of the phone. The v1 spec has no data that records these steps. The app must not calculate them from the current state of a document, because the current state does not show what occurred or when.

## Proposal

Record one event for each step. Keep the events in an append-only log for each document. The routing slip reads only this log.

### Table `document_events`

| Column         | Type    | Description                                                   |
| -------------- | ------- | ------------------------------------------------------------- |
| `id`           | text    | Primary key.                                                  |
| `document_id`  | text    | The document. Foreign key to `documents.id`, delete cascades. |
| `kind`         | text    | `captured`, `processed`, `encrypted` or `exported`.           |
| `occurred_at`  | integer | The time of the event in milliseconds, UTC.                   |
| `payload_json` | text    | The data of the event. The contents depend on `kind`.         |

Add an index on `(document_id, occurred_at)`.

### Table `routes`

| Column       | Type | Description                                          |
| ------------ | ---- | ---------------------------------------------------- |
| `id`         | text | Primary key.                                         |
| `kind`       | text | `folder`, `webdav`, `smb`, `sftp` or `paperless`.    |
| `short_name` | text | The name in a route tag, for example "Paperless".    |
| `full_name`  | text | The name in a sentence, for example "Paperless-ngx". |
| `host`       | text | The host of the destination.                         |

A document that stays on the phone has no route. "Phone only" is not a row in this table.

### Column `documents.route_id`

A nullable foreign key to `routes.id`. It holds the route that received the document. It is `NULL` while the document is only on the phone.

This column is a copy for the library list, so that the list does not read the event log of each document. The event log is the source of truth. Invariant: `route_id` is the `routeId` of the last `exported` event of the document, or `NULL` when there is no such event. The export writes the event and the column in one transaction. If the two disagree, the library tag and the slip show different results. In the first round only a test on the sample data keeps them the same.

## Event kinds and payloads

| Kind        | Payload                        | Written when                                       |
| ----------- | ------------------------------ | -------------------------------------------------- |
| `captured`  | `pageCount`, `source`          | The user completes a capture session or an import. |
| `processed` | `shadowsRemoved`, `wordsFound` | Image clean-up completes.                          |
| `encrypted` | none                           | The document is encrypted in storage.              |
| `exported`  | `routeId`, `routeName`, `host` | A route confirms that it received the document.    |

`source` is `camera` or `import`. An event with no `source` is from the camera. The slip shows "Captured" for the camera and "Imported" for an import.

`wordsFound` is optional. It is present only when text recognition ran. With no `wordsFound`, the slip shows "Cleaned on this phone" and no word count. The log is append-only, thus an event must not state a step that did not occur.

The `exported` payload keeps a copy of the route name and the host. Thus the slip stays correct when the user renames or deletes the route.

## Rules

- The log is append-only. No code changes or deletes one event.
- Only the processing code and the export code write events. The UI does not write events.
- The log is never synchronized and never leaves the phone.
- When the user deletes a document, the app deletes its events with it.
- An event is written only after its step is complete. A step that fails writes no event.

## What the routing slip reads

The slip reads all events of one document and sorts them by `occurred_at`. Each event is one step. A step with the kind `exported` is the step that left the phone. A document with no `exported` event has no such step. The slip does not read `documents.route_id` or the `routes` table.

The first version of this logic is in `apps/mobile/src/library/domain/routing-slip.ts`, with sample data in place of the tables.

## Decisions

The owner made these decisions on 2026-12-09.

1. A failed export writes no event. The export queue holds it, and the Document screen shows it from the queue with a Retry action. The slip shows only completed steps.
2. Each send writes one `exported` event and is one step on the slip. This is also true for a second send to the same route.
3. A step shows the year only when the event is not in the current year, for example "2 Dec 2025, 00:01".
4. A change of a document (crop, filter, signature, added text) is not an event.
5. `documents.route_id` holds the route of the last send only. The slip shows all routes.
6. The line at the end of the slip is a statement that the app can prove. With no `exported` event: "This scan did not leave this phone." With one or more: "The app sent this scan only to the routes above." The app cannot know who operates the host of a route, thus it makes no statement about company servers.
