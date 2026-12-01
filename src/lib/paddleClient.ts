"use client";

import { initializePaddle, type Paddle, type PaddleEventData } from "@paddle/paddle-js";

/** Listeners for Paddle.js checkout events (closed, completed, …). */
const listeners = new Set<(event: PaddleEventData) => void>();
let paddle: Promise<Paddle | undefined> | undefined;

/**
 * Loads and initializes Paddle.js once per page. Initializing also opens a checkout
 * from a `?_ptxn=txn_…` link (Paddle's default payment link points at /pricing).
 */
export function loadPaddle(): Promise<Paddle | undefined> {
  const token = process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN;
  if (!token) return Promise.resolve(undefined);
  paddle ??= initializePaddle({
    token,
    // test_… tokens are sandbox, live_… tokens are production.
    environment: token.startsWith("live_") ? "production" : "sandbox",
    eventCallback: (event) => listeners.forEach((fn) => fn(event)),
  }).catch((err) => {
    console.error("[paddle] failed to load Paddle.js", err);
    paddle = undefined;
    return undefined;
  });
  return paddle;
}

export function onPaddleEvent(fn: (event: PaddleEventData) => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
