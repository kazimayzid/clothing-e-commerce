export function customerNoteAuditState(note: { id: string; customerId: string; content: string }) {
  return {
    noteId: note.id,
    customerId: note.customerId,
    contentLength: note.content.length,
  };
}
