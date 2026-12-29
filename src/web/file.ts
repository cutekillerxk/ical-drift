// Windows WebKit can report a transient NotFoundError on a file extracted
// with a whole-second timestamp. Retry only that read on the selected File.
export async function readBytes(file: File, signal: AbortSignal): Promise<ArrayBuffer> {
  const deadline = performance.now() + 500;
  for (let attempt = 1; ; attempt++) {
    if (signal.aborted) throw signal.reason;
    try {
      return await file.arrayBuffer();
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "NotFoundError" ||
        file.lastModified % 1000 !== 0 || attempt >= 16 || signal.aborted ||
        performance.now() + 5 >= deadline) throw error;
      await new Promise<void>(resolve => setTimeout(resolve, 5));
      // Background tabs can resume long after a short timer was scheduled.
      if (performance.now() >= deadline) throw error;
    }
  }
}
