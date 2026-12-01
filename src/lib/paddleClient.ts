import { initializePaddle, type Paddle } from "@paddle/paddle-js";

let paddle: Promise<Paddle | undefined> | undefined;

/**
 * Paddle.js for the browser, loaded once. The client-side token decides the
 * environment: test_… tokens are sandbox, live_… tokens are production.
 */
export function getPaddle(): Promise<Paddle | undefined> {
  const token = process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN;
  if (!token) return Promise.resolve(undefined);
  paddle ??= initializePaddle({
    token,
    environment: token.startsWith("live_") ? "production" : "sandbox",
  }).catch((err) => {
    paddle = undefined; // allow a retry on the next click
    throw err;
  });
  return paddle;
}
