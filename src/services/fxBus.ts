import { FxBurstKind, FxPresetId } from '../engine/fxPresets';

export interface FxEmitPayload {
  preset: FxPresetId;
  originX?: number;
  originY?: number;
  kind?: FxBurstKind;
}

type FxListener = (payload: FxEmitPayload) => void;

const fxListeners = new Set<FxListener>();

export function emitFx(payload: FxEmitPayload): void {
  if (payload.preset === 'classic-none' || fxListeners.size === 0) {
    return;
  }
  for (const listener of fxListeners) {
    listener(payload);
  }
}

export function subscribeFx(listener: FxListener): () => void {
  fxListeners.add(listener);
  return () => {
    fxListeners.delete(listener);
  };
}

export function getFxSubscriberCount(): number {
  return fxListeners.size;
}
