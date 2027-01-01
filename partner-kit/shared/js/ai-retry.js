// Asks the AI once more when the connection drops before any answer arrives. Nothing has
// happened yet at that point, so asking again cannot book or send anything twice.
export class AiRetry {
  static WAIT_MS = 1000;
  // A reply this slow was not a dropped connection, and a visitor should not wait twice.
  static QUICK_MS = 10000;

  static start() {
    const send = window.fetch.bind(window);
    window.fetch = (address, options) => {
      const url = String(address?.url ?? address);
      return url.endsWith("/chat/completions") ? AiRetry.ask(() => send(address, options), options?.signal) : send(address, options);
    };
  }

  static async ask(send, signal) {
    const started = Date.now();
    let dropped;
    try {
      const reply = await send();
      if (![502, 503, 504].includes(reply.status)) {
        return reply;
      }
      dropped = () => reply;
    } catch (error) {
      dropped = () => { throw error; };
    }
    if (signal?.aborted || Date.now() - started > AiRetry.QUICK_MS) {
      return dropped();
    }
    await new Promise((resolve) => setTimeout(resolve, AiRetry.WAIT_MS));
    return send();
  }
}
