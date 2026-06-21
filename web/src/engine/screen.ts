// Presents the 160x120 8-bit framebuffer to the canvas: palette LUT -> ImageData
// -> offscreen canvas -> integer-scaled nearest-neighbor drawImage.
import { BITMAP } from './bitmap'
import { lut } from './palette'

export const SCREEN_W = 160
export const SCREEN_H = 120

let canvas: HTMLCanvasElement
let ctx: CanvasRenderingContext2D
let off: HTMLCanvasElement | OffscreenCanvas
let offCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
let image: ImageData
let u32: Uint32Array

export function initScreen(c: HTMLCanvasElement): void {
  canvas = c
  ctx = c.getContext('2d', { alpha: false })!
  off = document.createElement('canvas')
  off.width = SCREEN_W
  off.height = SCREEN_H
  offCtx = off.getContext('2d', { alpha: false })!
  image = offCtx.createImageData(SCREEN_W, SCREEN_H)
  u32 = new Uint32Array(image.data.buffer)
  resize()
  window.addEventListener('resize', resize)
}

// Integer-scale the canvas backing store to the largest multiple of 160x120
// that fits the window, and letterbox.
function resize(): void {
  const maxW = window.innerWidth
  const maxH = window.innerHeight
  let scale = Math.floor(Math.min(maxW / SCREEN_W, maxH / SCREEN_H))
  if (scale < 1) scale = 1
  canvas.width = SCREEN_W * scale
  canvas.height = SCREEN_H * scale
  canvas.style.width = `${SCREEN_W * scale}px`
  canvas.style.height = `${SCREEN_H * scale}px`
  ctx.imageSmoothingEnabled = false
}

export function present(swap: BITMAP): void {
  const data = swap.data
  for (let i = 0; i < SCREEN_W * SCREEN_H; i++) u32[i] = lut[data[i]]
  ;(offCtx as CanvasRenderingContext2D).putImageData(image, 0, 0)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(off as CanvasImageSource, 0, 0, canvas.width, canvas.height)
}
