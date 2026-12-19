import type { WorkerRequest, WorkerResponse } from "./protocol";

type Pending = { resolve: (r: WorkerResponse) => void };
type RequestBody = WorkerRequest extends infer T ? (T extends unknown ? Omit<T, "id"> : never) : never;

/** Promise wrapper around the analysis worker. */
export class PlanWorker {
  private worker: Worker;
  private seq = 0;
  private pending = new Map<number, Pending>();

  constructor() {
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const p = this.pending.get(e.data.id);
      if (p) {
        this.pending.delete(e.data.id);
        p.resolve(e.data);
      }
    };
  }

  private send(req: RequestBody, transfer: Transferable[] = []): Promise<WorkerResponse> {
    const id = ++this.seq;
    return new Promise((resolve) => {
      this.pending.set(id, { resolve });
      this.worker.postMessage({ ...req, id }, transfer);
    });
  }

  analyzeText(text: string) {
    return this.send({ type: "analyze", text });
  }

  analyzeBytes(bytes: ArrayBuffer) {
    return this.send({ type: "analyze", bytes }, [bytes]);
  }

  redact(renameObjects: boolean) {
    return this.send({ type: "redact", renameObjects });
  }
}
