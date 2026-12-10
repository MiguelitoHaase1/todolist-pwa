/**
 * Files on a card, 2026-12-10 (hypothesis aecdc4d7). Images, PDFs and
 * markdown attach to a task through the edit sheet, live in the private
 * task-files bucket, and show as a paperclip count on the card.
 *
 * No DOM environment: the pure helpers sit between markers in the inline
 * script, and the wiring is checked by reading the markup.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf-8");

function helpers() {
  const start = html.indexOf("// --- attachments ---");
  const end = html.indexOf("// --- end attachments ---");
  assert.ok(start !== -1 && end > start, "attachments block not found");
  return new Function(
    `${html.slice(start, end)}; return { fileProblem, storagePath, formatSize, clipBadge, MAX_FILE_BYTES };`,
  )();
}

describe("fileProblem", () => {
  const ok = (name, type, size = 1000) => helpers().fileProblem({ name, type, size });
  it("accepts images, PDFs, markdown and plain text", () => {
    assert.equal(ok("shot.png", "image/png"), null);
    assert.equal(ok("IMG_0042.HEIC", "image/heic"), null);
    assert.equal(ok("contract.pdf", "application/pdf"), null);
    assert.equal(ok("brief.md", "text/markdown"), null);
    assert.equal(ok("notes.txt", "text/plain"), null);
  });
  it("accepts markdown by extension when the browser gives no type", () => {
    assert.equal(ok("brief.md", ""), null);
    assert.equal(ok("brief.markdown", ""), null);
  });
  it("refuses other types", () => {
    assert.match(ok("setup.exe", "application/x-msdownload"), /type/i);
    assert.match(ok("archive.zip", "application/zip"), /type/i);
  });
  it("refuses files over 20 MB", () => {
    const { fileProblem, MAX_FILE_BYTES } = helpers();
    assert.equal(MAX_FILE_BYTES, 20 * 1024 * 1024);
    assert.match(fileProblem({ name: "big.pdf", type: "application/pdf", size: 25 * 1024 * 1024 }), /20 MB/);
    assert.equal(fileProblem({ name: "edge.pdf", type: "application/pdf", size: MAX_FILE_BYTES }), null);
  });
});

describe("storagePath", () => {
  it("puts the file under the task id with a unique prefix", () => {
    assert.equal(helpers().storagePath("task-1", "brief.md", "abc"), "task-1/abc-brief.md");
  });
  it("makes the filename safe for a storage key", () => {
    assert.equal(helpers().storagePath("t", "Møde notes (v2).pdf", "u"), "t/u-M_de_notes__v2_.pdf");
  });
  it("caps very long names but keeps the extension", () => {
    const p = helpers().storagePath("t", "x".repeat(300) + ".pdf", "u");
    assert.ok(p.length <= 2 + 2 + 100, `too long: ${p.length}`);
    assert.ok(p.endsWith(".pdf"));
  });
});

describe("formatSize", () => {
  it("reads like a person would say it", () => {
    const { formatSize } = helpers();
    assert.equal(formatSize(512), "512 B");
    assert.equal(formatSize(1536), "1.5 KB");
    assert.equal(formatSize(3.4 * 1024 * 1024), "3.4 MB");
  });
});

describe("clipBadge", () => {
  it("shows nothing for a card without files", () => {
    assert.equal(helpers().clipBadge(0), "");
    assert.equal(helpers().clipBadge(undefined), "");
  });
  it("shows a paperclip with the count", () => {
    assert.match(helpers().clipBadge(2), /class="clip-indicator"[^>]*>📎\s*2</);
  });
});

describe("attachments wiring", () => {
  it("the edit sheet has a Files field with a picker and a list", () => {
    for (const id of ["edit-files-field", "edit-files-input", "edit-files-list", "edit-files-attach"]) {
      assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
    }
    assert.match(html, /id="edit-files-input"[^>]*multiple/);
    assert.match(html, /id="edit-files-input"[^>]*accept="[^"]*image\/\*[^"]*application\/pdf/);
  });
  it("the card shows the paperclip count", () => {
    const card = html.slice(html.indexOf("function taskCard"), html.indexOf("function escHtml"));
    assert.ok(card.includes("clipBadge("), "taskCard does not render clipBadge");
  });
  it("the Files field stays hidden until the table exists", () => {
    assert.match(html, /async function loadAttachmentCounts\(\)/);
    assert.match(html, /attachmentsReady/);
  });
  it("uploads go to the private task-files bucket and open through signed URLs", () => {
    assert.ok(html.includes("/storage/v1/object/task-files/"), "no upload path");
    assert.ok(html.includes("/storage/v1/object/sign/task-files/"), "no signed URL path");
    assert.ok(!html.includes("/storage/v1/object/public/task-files"), "must not use public URLs");
  });
  it("files picked while creating a task upload once the task exists", () => {
    const save = html.slice(html.indexOf("async function saveNewTask"), html.indexOf("async function saveNewTask") + 1500);
    const copy = save.indexOf("pendingFiles.slice()");
    const close = save.indexOf("closeSheet()");
    const upload = save.indexOf("uploadPending(created.id, files)");
    assert.ok(copy !== -1 && upload !== -1, "saveNewTask does not copy and upload pending files");
    assert.ok(copy < close, "pending files must be copied before closeSheet clears them");
  });
});

// task_events has a CHECK on event_type (todolist repo, latest:
// supabase/migrations/20261210210000_task_attachments.sql). An unknown type is
// a silent 400, because emitEvent swallows errors. Keep this list in step
// with that constraint.
const ALLOWED_EVENT_TYPES = [
  "created", "status_changed", "priority_changed", "deferred", "due_date_set",
  "title_changed", "description_changed", "note_added", "file_added", "file_removed",
];

describe("task_events types", () => {
  it("every event the board emits is allowed by the table", () => {
    const used = [...html.matchAll(/emitEvent\([^,]+,\s*'([a-z_]+)'/g)].map(m => m[1]);
    assert.ok(used.includes("file_added") && used.includes("file_removed"));
    for (const t of used) assert.ok(ALLOWED_EVENT_TYPES.includes(t), `emits '${t}', which task_events refuses`);
  });
});
