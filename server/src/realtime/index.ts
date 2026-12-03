import type { Server as HttpServer } from "node:http";

export async function initRealtime(_httpServer: HttpServer): Promise<void> {
  // Realtime wiring is owned by Person B.
}
