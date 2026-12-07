// Runs async jobs one at a time, in arrival order. Commands from the mic, the earpiece, Wispr Flow
// and the type box all go through one queue, so a second command never interleaves with the
// dialogue state of the first (and each keeps its own source).

export function createSerial() {
  let tail = Promise.resolve();
  return function serial(job) {
    const run = tail.then(() => job());
    tail = run.catch(() => {});
    return run;
  };
}
