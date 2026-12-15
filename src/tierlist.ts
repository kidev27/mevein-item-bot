import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { buildScores, entryProblems, scoreRules, tierOf } from './build-score.ts';
import { calculateCharacter } from './character.ts';
import type { CharacterResult } from './character.ts';
import { characterCodeFor, decodeCharacter } from './character-code.ts';

export type EntryStatus = 'pending' | 'approved' | 'rejected' | 'superseded' | 'removed';
export interface ReviewCopy { destination: string; messageId: string; status: EntryStatus }
/**
 * One submitted build. Only the character code is kept, not its scores: scores are worked out again each time,
 * so changed weights in data/build-score.json or a new live tune apply to every entry at once.
 */
export interface TierEntry {
  id: string;
  code: string;
  classId: string;
  name?: string;
  /** The Discord user who submitted it, and where. */
  userId: string;
  guildId?: string;
  status: EntryStatus;
  submittedAt: string;
  reviewedAt?: string;
  reviewerId?: string;
  previousId?: string;
  notes?: string;
  reason?: string;
  removedBy?: string;
  removedAt?: string;
  copies?: ReviewCopy[];
}

/** The tier lists a build is ranked in: the score names in data/build-score.json, such as overall, dps and find. */
/**
 * Whether two entries are the same character: same class and name (names are unique in game). One Discord user can
 * submit several characters, such as alts or a friend's; unnamed builds count as the submitter's one character.
 */
const sameCharacter = (a: Pick<TierEntry, 'classId' | 'name' | 'userId'>, b: Pick<TierEntry, 'classId' | 'name' | 'userId'>) =>
  a.classId === b.classId && (a.name || b.name ? a.name?.toLowerCase() === b.name?.toLowerCase() : a.userId === b.userId);

export const tierLists = () => Object.keys(scoreRules.scores);
export const listName = (list: string) => ({ overall: 'Overall', dps: 'DPS', find: 'Item Find' })[list] ?? list;

/**
 * Tier list entries in one JSON file. The bot is a single process and writes rarely, so a file is enough;
 * each save goes to a temporary file first so a crash can't leave half a file.
 * shortcut: one file, read whole; move to a database if the list grows past a few thousand entries.
 */
export class TierStore {
  #file: string;
  #entries: TierEntry[];
  constructor(file: string) {
    this.#file = file;
    this.#entries = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).entries : [];
  }

  entries(status?: EntryStatus) {
    return this.#entries.filter(entry => !status || entry.status === status);
  }

  get(id: string) {
    return this.#entries.find(entry => entry.id === id);
  }

  recordCopy(entry: TierEntry, copy: ReviewCopy) {
    entry.copies = [...(entry.copies ?? []).filter(c => c.destination !== copy.destination), copy];
    this.#save();
  }

  /** Adds a build to review. Throws a user-facing error when it can't enter the tier list. */
  submit(result: CharacterResult, userId: string, guildId?: string) {
    const problems = entryProblems(result);
    if (!result.name) problems.push('Add a character name using Edit build before submitting.');
    if (problems.length) throw new Error(`This build can't enter the tier list yet:\n- ${problems.join('\n- ')}`);
    const code = characterCodeFor(result);
    const character = { classId: result.class.id, name: result.name, userId };
    const previous = this.entries('approved').find(other => sameCharacter(other, character));
    const pending = this.entries('pending').find(other => sameCharacter(other, character));
    const key = (value: string) => value.replace(/:name-[^ ]+/, '').split(' ').sort().join(' ');
    if (previous && key(previous.code) === key(code)) throw new Error('This build is already approved on the tier list.');
    if (pending && key(pending.code) === key(code)) throw new Error('This build is already waiting for review.');
    if (pending) pending.status = 'superseded';
    const entry: TierEntry = {
      id: randomUUID(), previousId: previous?.id, code, classId: result.class.id, name: result.name, userId, guildId,
      status: 'pending', submittedAt: new Date().toISOString(),
    };
    this.#entries.push(entry);
    this.#save();
    return entry;
  }

  /** Approves or rejects a pending entry. An approved build replaces the same character's earlier one. */
  review(id: string, approve: boolean, reviewerId: string, notes = '', reason = '') {
    const entry = this.get(id);
    if (!entry) throw new Error('That submission no longer exists.');
    if (entry.status !== 'pending') throw new Error(`That submission was already ${entry.status}.`);
    if (approve) {
      const previous = this.entries('approved').find(other => sameCharacter(other, entry));
      if (previous) previous.status = 'superseded';
    }
    if (!approve && !reason.trim()) throw new Error('Enter a rejection reason.');
    Object.assign(entry, { notes: notes.trim(), reason: reason.trim(), status: approve ? 'approved' : 'rejected', reviewedAt: new Date().toISOString(), reviewerId });
    this.#save();
    return entry;
  }

  /** Takes an entry off the list. */
  remove(id: string, reviewerId: string, reason: string) {
    const entry = this.get(id);
    if (!entry) throw new Error('That entry no longer exists.');
    if (entry.status !== 'approved') throw new Error('Only current approved builds can be removed.');
    if (!reason.trim()) throw new Error('Enter a removal reason.');
    entry.status = 'removed';
    entry.reason = reason.trim();
    entry.removedBy = reviewerId;
    entry.removedAt = new Date().toISOString();
    this.#save();
    return entry;
  }

  #save() {
    try {
      this.#write();
    } catch (error) {
      this.#entries = existsSync(this.#file) ? JSON.parse(readFileSync(this.#file, 'utf8')).entries : [];
      throw error;
    }
  }

  #write() {
    mkdirSync(dirname(this.#file), { recursive: true });
    const temporary = `${this.#file}.tmp`;
    writeFileSync(temporary, `${JSON.stringify({ entries: this.#entries }, null, 2)}\n`);
    renameSync(temporary, this.#file);
  }
}

/**
 * Whether a build belongs in the public history: approved, then either still ranked or replaced by a later approval.
 * Pending, rejected and removed builds, and pending builds a newer submission replaced, are left out.
 */
const wasApproved = (entry: TierEntry) => !!entry.reviewedAt && (entry.status === 'approved' || entry.status === 'superseded');

/**
 * The approved build that an approved build replaced. `previousId` names the build that was ranked when the update
 * was submitted; one removed since then is skipped in favour of the build before it. `missing` is true when a record
 * names a build that is no longer stored, so callers can say so instead of treating it as a first approval.
 */
export function previousApproved(entries: TierEntry[], entry: TierEntry): { entry?: TierEntry; missing: boolean } {
  const seen = new Set([entry.id]);
  for (let id = entry.previousId; id && !seen.has(id);) {
    seen.add(id);
    const found = entries.find(other => other.id === id);
    if (!found) return { missing: true };
    if (wasApproved(found)) return { entry: found, missing: false };
    id = found.previousId;
  }
  return { missing: false };
}

/** A ranked build. `tier` is missing for builds more than the tier list's span below the class's best. */
export interface Ranked { entry: TierEntry; result: CharacterResult; score: number; tier?: string; place: number }

/**
 * Eligible builds shared by rankings and item search. Entries that no longer meet the entry rules,
 * or no longer load (an item removed from the game), are left out rather than failing the whole list.
 */
export function approvedBuilds(entries: TierEntry[], classId?: string) {
  return entries
    .filter(entry => entry.status === 'approved' && (!classId || entry.classId === classId))
    .flatMap(entry => {
      try {
        const result = calculateCharacter(decodeCharacter(entry.code));
        return entryProblems(result).length ? [] : [{ entry, result }];
      } catch {
        return [];
      }
    });
}

export function rankClass(entries: TierEntry[], classId: string, list: string): Ranked[] {
  const scored = approvedBuilds(entries, classId)
    .map(({ entry, result }) => ({ entry, result, score: buildScores(result)[list] }))
    .sort((a, b) => b.score - a.score);
  const scores = scored.map(item => item.score);
  return scored.map((item, index) => ({ ...item, tier: tierOf(item.score, scores), place: index + 1 }));
}

/**
 * The sheet's Rank: the build's tier and place in its class's overall list, when this exact build is approved.
 * Builds far below the class's best get a place but no tier, as in the tier list.
 */
export function rankOf(entries: TierEntry[], result: CharacterResult, list = 'overall') {
  const code = characterCodeFor(result);
  const found = rankClass(entries, result.class.id, list).find(item => item.entry.code === code);
  if (!found) return undefined;
  return [found.tier, `#${found.place} ${listName(list)}`].filter(Boolean).join(' · ');
}
