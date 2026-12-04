import { AppError } from "../shared/errors";
import type { RawSignal } from "../scoring/types";
import { SignalIngestor } from "./ingest";

let ingestor: SignalIngestor | null = null;
let sessionEndHandler: ((sessionId: string, examId: string) => Promise<void>) | null = null;

export function setSignalIngestor(instance: SignalIngestor): void {
  ingestor = instance;
}

export function setSessionEndHandler(handler: (sessionId: string, examId: string) => Promise<void>): void {
  sessionEndHandler = handler;
}

export async function notifySessionEnded(sessionId: string, examId: string): Promise<void> {
  await sessionEndHandler?.(sessionId, examId);
}

export async function ingestSignals(input: {
  sessionId: string;
  candidateId: string;
  signals: RawSignal[];
}) {
  if (!ingestor) {
    throw new AppError(503, "REALTIME_UNAVAILABLE", "Signal processing is not ready");
  }
  return ingestor.ingest(input);
}
