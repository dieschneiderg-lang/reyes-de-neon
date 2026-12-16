/**
 * Web Worker del motor (tipo módulo). Recibe peticiones `think`, busca y contesta.
 * La cancelación no pasa por aquí: el hilo principal termina el worker y crea otro.
 */
import { handleRequest, warmUp, type WorkerRequest, type WorkerResponse } from './protocol';

/** Lo mínimo del ámbito global de un worker dedicado (el proyecto compila con la lib DOM). */
interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse): void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (event) => {
  scope.postMessage(handleRequest(event.data));
};

warmUp();
scope.postMessage({ type: 'ready' });
