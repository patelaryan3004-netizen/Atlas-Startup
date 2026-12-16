// Adds a row to a review queue, which is one JSON file (submissions, edits, feedback, corrections).
//
// Two posts at the same moment used to read the same file, each add a row and write it back, so one row was lost. Here every change to one file waits for the one before it (in this
// process: the server is one process), and the file is written whole to a temporary name and then renamed over the old one, so a crash in the middle leaves the old file, never half of one.
// A queue that holds `max` rows takes no more: FULL says so.
import { randomBytes } from 'node:crypto';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { QUEUE_MAX } from '../middleware/limits.js';

export const FULL = Symbol('queue full');

const chains = new Map();

export function appendRow(file, row, { max = QUEUE_MAX } = {}) {
  const run = async () => {
    let rows;
    try { rows = JSON.parse(await readFile(file, 'utf-8')); } catch (err) { if (err.code !== 'ENOENT') throw err; rows = []; }
    if (rows.length >= max) return FULL;
    rows.push(row);
    const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    await writeFile(tmp, `${JSON.stringify(rows, null, 2)}\n`, 'utf-8');
    await rename(tmp, file);
    return row;
  };
  const done = (chains.get(file) ?? Promise.resolve()).then(run, run);
  chains.set(file, done.catch(() => {}));
  return done;
}
