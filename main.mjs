import fs from 'node:fs';
import path from 'node:path';

// Top-10 word frequency: byte scan + open-addressing hash table.
// No string is allocated per word; only the final <=10 words are decoded.

function processBuffer(buf) {
  const n = buf.length;
  if (n === 0) return '';

  // Size the table from the input length to avoid most rehashes.
  let cap = 1024;
  const guess = n >> 4; // rough upper bound on distinct words
  while (cap < guess && cap < 1 << 24) cap <<= 1;

  let starts = new Int32Array(cap);
  let lens = new Int32Array(cap);
  let counts = new Int32Array(cap);
  let hashes = new Uint32Array(cap);
  let mask = cap - 1;
  let distinct = 0;
  let growAt = (cap * 0.7) | 0;

  const grow = () => {
    const oldStarts = starts, oldLens = lens, oldCounts = counts, oldHashes = hashes;
    cap <<= 1;
    mask = cap - 1;
    growAt = (cap * 0.7) | 0;
    starts = new Int32Array(cap);
    lens = new Int32Array(cap);
    counts = new Int32Array(cap);
    hashes = new Uint32Array(cap);
    for (let i = 0; i < oldLens.length; i++) {
      const l = oldLens[i];
      if (l === 0) continue;
      const h = oldHashes[i];
      let idx = h & mask;
      while (lens[idx] !== 0) idx = (idx + 1) & mask;
      starts[idx] = oldStarts[i];
      lens[idx] = l;
      counts[idx] = oldCounts[i];
      hashes[idx] = h;
    }
  };

  let i = 0;
  while (i < n) {
    let c = buf[i];
    if (c < 97 || c > 122) {
      i++;
      continue;
    }
    // Inner word loop: hash bytes until the next separator. The hash
    // stays signed here (Math.imul works on 32-bit patterns either way);
    // it is normalized to unsigned once, at finalize time below.
    const wordStart = i;
    let hash = 2166136261;
    do {
      hash = Math.imul(hash ^ c, 16777619);
      i++;
      if (i >= n) break;
      c = buf[i];
    } while (c >= 97 && c <= 122);

    const wlen = i - wordStart;
    // Final avalanche so low bits (used for bucket index) are well mixed.
    // Keep h unsigned: hashes[] is a Uint32Array, so a signed h would
    // never compare equal to the stored value and duplicates would split.
    let h = hash;
    h ^= h >>> 16;
    h = Math.imul(h, 2246822519) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;

    let idx = h & mask;
    for (;;) {
      const l = lens[idx];
      if (l === 0) {
        starts[idx] = wordStart;
        lens[idx] = wlen;
        counts[idx] = 1;
        hashes[idx] = h;
        distinct++;
        if (distinct >= growAt) grow();
        break;
      }
      if (l === wlen && hashes[idx] === h) {
        const s = starts[idx];
        let same = true;
        for (let j = 0; j < wlen; j++) {
          if (buf[s + j] !== buf[wordStart + j]) { same = false; break; }
        }
        if (same) {
          counts[idx]++;
          break;
        }
      }
      idx = (idx + 1) & mask;
    }
  }

  if (distinct === 0) return '';

  // Lexicographic compare of two table slots by their bytes in buf.
  const lexCmp = (a, b) => {
    const sa = starts[a], sb = starts[b];
    const la = lens[a], lb = lens[b];
    const m = la < lb ? la : lb;
    for (let j = 0; j < m; j++) {
      const d = buf[sa + j] - buf[sb + j];
      if (d !== 0) return d;
    }
    return la - lb;
  };
  const rankCmp = (a, b) => (counts[b] - counts[a]) || lexCmp(a, b);

  let top;
  if (distinct <= 4096) {
    top = [];
    for (let i = 0; i < cap; i++) if (lens[i] !== 0) top.push(i);
    top.sort(rankCmp);
    if (top.length > 10) top.length = 10;
  } else {
    // Find the 10th-largest count (threshold) via quickselect on a copy.
    const cs = new Int32Array(distinct);
    let k = 0;
    for (let i = 0; i < cap; i++) if (lens[i] !== 0) cs[k++] = counts[i];
    let lo = 0, hi = distinct - 1;
    const target = 9; // index of 10th largest in descending order
    while (lo < hi) {
      const pivot = cs[(lo + hi) >> 1];
      let a = lo, b = hi;
      while (a <= b) {
        while (cs[a] > pivot) a++;
        while (cs[b] < pivot) b--;
        if (a <= b) {
          const t = cs[a]; cs[a] = cs[b]; cs[b] = t;
          a++; b--;
        }
      }
      if (target <= b) hi = b;
      else if (target >= a) lo = a;
      else break;
    }
    const threshold = cs[target];

    // All words above the threshold are in. For words exactly at the
    // threshold, keep only the lexicographically smallest ones needed
    // to fill up to 10 (bounded insertion list, size <= 10).
    const above = [];
    for (let i = 0; i < cap; i++) {
      if (lens[i] !== 0 && counts[i] > threshold) above.push(i);
    }
    const need = 10 - above.length;
    const tied = []; // kept sorted ascending by word
    if (need > 0) {
      for (let i = 0; i < cap; i++) {
        if (lens[i] === 0 || counts[i] !== threshold) continue;
        if (tied.length === need && lexCmp(i, tied[need - 1]) >= 0) continue;
        let pos = tied.length;
        while (pos > 0 && lexCmp(i, tied[pos - 1]) < 0) pos--;
        tied.splice(pos, 0, i);
        if (tied.length > need) tied.length = need;
      }
    }
    top = above.concat(tied);
    top.sort(rankCmp);
  }

  let out = '';
  for (let i = 0; i < top.length; i++) {
    const idx = top[i];
    out += buf.toString('utf8', starts[idx], starts[idx] + lens[idx]);
    out += ' ';
    out += counts[idx];
    out += '\n';
  }
  return out;
}

function listInputs(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const files = [];
  for (const e of entries) {
    if (e.isFile() && e.name.endsWith('.in')) files.push(e.name);
  }
  return files.length > 0 ? files : null;
}

function processDirectory(inDir, outDir, files) {
  fs.mkdirSync(outDir, { recursive: true });
  for (const name of files) {
    const buf = fs.readFileSync(path.join(inDir, name));
    const outName = name.slice(0, -3) + '.out';
    fs.writeFileSync(path.join(outDir, outName), processBuffer(buf));
  }
}

const rootFiles = listInputs('/input');
if (rootFiles) {
  processDirectory('/input', '/output', rootFiles);
} else {
  const localIn = path.join(import.meta.dirname, 'input');
  const localFiles = listInputs(localIn);
  if (localFiles) {
    processDirectory(localIn, path.join(import.meta.dirname, 'output'), localFiles);
  } else {
    const buf = fs.readFileSync(0);
    const out = processBuffer(buf);
    if (out) process.stdout.write(out);
  }
}
