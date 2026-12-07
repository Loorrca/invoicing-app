// Objet "process" minimal (code Node de electron/) sur le telephone.
export const process = {
  platform: "android",
  env: { NODE_ENV: "production" },
  argv: [],
  versions: {},
  version: "v20.0.0",
  cwd: () => "/",
  nextTick: (fn, ...args) => queueMicrotask(() => fn(...args)),
  on() {},
  once() {},
  emitWarning() {},
};
export default process;
