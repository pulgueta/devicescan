# Proposal: an event log for the routing slip

Status: proposal. This document does not change the v1 spec. The team must approve it before the storage work starts.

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

| Kind        | Payload                        | Written when                                    |
| ----------- | ------------------------------ | ----------------------------------------------- |
| `captured`  | `pageCount`                    | The user completes a capture session.           |
| `processed` | `shadowsRemoved`, `wordsFound` | Image clean-up and text recognition complete.   |
| `encrypted` | none                           | The document is encrypted in storage.           |
| `exported`  | `routeId`, `routeName`, `host` | A route confirms that it received the document. |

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

## Open questions

1. Does a failed export get an event, so that the slip can show it?
2. Does a second export to the same route add a second step, or replace the first one on the slip?
3. Does the slip show the year when an event is not in the current year?
4. Is a change of a document (crop, sign, added text) an event?
5. Does `documents.route_id` hold the last route only, when a document goes to two routes?
6. Does the line "No company server saw this scan." stay the same for each route kind?
