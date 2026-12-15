import fs from "node:fs";
import path from "node:path";

function processBuffer(buf) {
  const n = buf.length;
  if (n === 0) return "";

  let cap = 1024;
  while (cap < (n >> 4) && cap < 1048576) cap <<= 1;
  let mask = cap - 1;
  let starts = new Int32Array(cap);
  let lens = new Int32Array(cap);
  let counts = new Int32Array(cap);
  let hashes = new Uint32Array(cap);
  let occupied = new Uint8Array(cap);
  let size = 0;

  function grow() {
    const oldCap = cap;
    const oldStarts = starts;
    const oldLens = lens;
    const oldCounts = counts;
    const oldHashes = hashes;
    const oldOccupied = occupied;
    cap <<= 1;
    mask = cap - 1;
    starts = new Int32Array(cap);
    lens = new Int32Array(cap);
    counts = new Int32Array(cap);
    hashes = new Uint32Array(cap);
    occupied = new Uint8Array(cap);
    for (let i = 0; i < oldCap; i++) {
      if (!oldOccupied[i]) continue;
      const h = oldHashes[i];
      let idx = h & mask;
      while (occupied[idx]) idx = (idx + 1) & mask;
      occupied[idx] = 1;
      starts[idx] = oldStarts[i];
      lens[idx] = oldLens[i];
      counts[idx] = oldCounts[i];
      hashes[idx] = h;
    }
  }

  let i = 0;
  while (i < n) {
    // Spec: lowercase a-z words separated by whitespace, so any byte
    // <= 32 is a separator and any byte above it is part of a word.
    if (buf[i] <= 32) {
      i++;
      continue;
    }
    const start = i;
    let h = 2166136261;
    while (i < n) {
      const b = buf[i];
      if (b <= 32) break;
      h = Math.imul(h ^ b, 16777619);
      i++;
    }
    const len = i - start;
    // Finalizer mix so the low bits used for slot selection are well
    // distributed even for short words, then normalize to unsigned.
    h ^= h >>> 16;
    h = Math.imul(h, 2246822519);
    h ^= h >>> 13;
    const hash = h >>> 0;

    let idx = hash & mask;
    for (;;) {
      if (!occupied[idx]) {
        if ((size + 1) * 10 > cap * 7) {
          grow();
          idx = hash & mask;
          while (occupied[idx]) idx = (idx + 1) & mask;
        }
        occupied[idx] = 1;
        starts[idx] = start;
        lens[idx] = len;
        counts[idx] = 1;
        hashes[idx] = hash;
        size++;
        break;
      }
      if (hashes[idx] === hash && lens[idx] === len) {
        const s = starts[idx];
        let same = true;
        for (let j = 0; j < len; j++) {
          if (buf[s + j] !== buf[start + j]) {
            same = false;
            break;
          }
        }
        if (same) {
          counts[idx]++;
          break;
        }
      }
      idx = (idx + 1) & mask;
    }
  }

  if (size === 0) return "";

  function compareWords(a, b) {
    const la = lens[a];
    const lb = lens[b];
    const m = la < lb ? la : lb;
    const sa = starts[a];
    const sb = starts[b];
    for (let j = 0; j < m; j++) {
      const d = buf[sa + j] - buf[sb + j];
      if (d !== 0) return d;
    }
    return la - lb;
  }

  function compareEntries(a, b) {
    const d = counts[b] - counts[a];
    if (d !== 0) return d;
    return compareWords(a, b);
  }

  const entries = new Int32Array(size);
  let e = 0;
  for (let k = 0; k < cap; k++) {
    if (occupied[k]) entries[e++] = k;
  }

  let top;
  if (size <= 10) {
    top = Array.from(entries);
    top.sort(compareEntries);
  } else if (size <= 20000) {
    top = Array.from(entries);
    top.sort(compareEntries);
    top.length = 10;
  } else {
    // Find the 10th largest count via quickselect on a copy of counts.
    const cs = new Int32Array(size);
    for (let k = 0; k < size; k++) cs[k] = counts[entries[k]];
    let lo = 0;
    let hi = size - 1;
    const target = 9;
    while (lo < hi) {
      const pivot = cs[(lo + hi) >> 1];
      let a = lo;
      let b = hi;
      while (a <= b) {
        while (cs[a] > pivot) a++;
        while (cs[b] < pivot) b--;
        if (a <= b) {
          const tmp = cs[a];
          cs[a] = cs[b];
          cs[b] = tmp;
          a++;
          b--;
        }
      }
      if (target <= b) hi = b;
      else if (target >= a) lo = a;
      else break;
    }
    const threshold = cs[target];

    const above = [];
    const tied = [];
    for (let k = 0; k < size; k++) {
      const idx = entries[k];
      const c = counts[idx];
      if (c > threshold) above.push(idx);
      else if (c === threshold) tied.push(idx);
    }
    const need = 10 - above.length;
    // Keep the `need` lexicographically smallest tied words (need <= 10).
    const best = [];
    for (let k = 0; k < tied.length; k++) {
      const idx = tied[k];
      if (best.length < need) {
        best.push(idx);
        if (best.length === need) best.sort(compareWords);
      } else if (need > 0 && compareWords(idx, best[need - 1]) < 0) {
        let pos = need - 1;
        while (pos > 0 && compareWords(idx, best[pos - 1]) < 0) {
          best[pos] = best[pos - 1];
          pos--;
        }
        best[pos] = idx;
      }
    }
    if (best.length < need) best.sort(compareWords);
    top = above.concat(best);
    top.sort(compareEntries);
  }

  let out = "";
  for (let k = 0; k < top.length; k++) {
    const idx = top[k];
    out += buf.toString("ascii", starts[idx], starts[idx] + lens[idx]);
    out += " ";
    out += counts[idx];
    out += "\n";
  }
  return out;
}

function listInputs(dir) {
  try {
    const names = fs.readdirSync(dir);
    const result = [];
    for (let k = 0; k < names.length; k++) {
      if (names[k].endsWith(".in")) result.push(names[k]);
    }
    return result;
  } catch {
    return [];
  }
}

function runFolder(inputDir, outputDir, names) {
  fs.mkdirSync(outputDir, { recursive: true });
  for (let k = 0; k < names.length; k++) {
    const name = names[k];
    const id = name.slice(0, name.length - 3);
    const data = fs.readFileSync(path.join(inputDir, name));
    fs.writeFileSync(path.join(outputDir, id + ".out"), processBuffer(data));
  }
}

const rootInputs = listInputs("/input");
if (rootInputs.length > 0) {
  runFolder("/input", "/output", rootInputs);
} else {
  const here = import.meta.dirname;
  const localInput = path.join(here, "input");
  const localInputs = listInputs(localInput);
  if (localInputs.length > 0) {
    runFolder(localInput, path.join(here, "output"), localInputs);
  } else {
    const data = fs.readFileSync(0);
    const out = processBuffer(data);
    if (out.length > 0) fs.writeSync(1, out);
  }
}
