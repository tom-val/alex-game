declare module 'chiptune3' {
  export class ChiptuneJsPlayer {
    constructor(cfg: { context?: AudioContext; repeatCount?: number; stereoSeparation?: number; interpolationFilter?: number })
    gain: GainNode
    play(buffer: ArrayBuffer): void
    stop(): void
    pause(): void
    unpause(): void
    setVol(v: number): void
    setRepeatCount(n: number): void
    setOrderRow(order: number, row: number): void
    setPos(seconds: number): void
    onInitialized(cb: () => void): void
    onError(cb: (e: unknown) => void): void
    onMetadata(cb: (m: unknown) => void): void
  }
}
