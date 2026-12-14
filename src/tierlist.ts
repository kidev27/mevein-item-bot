import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { buildScores, entryProblems, scoreRules, tierOf } from './build-score.ts';
import { calculateCharacter } from './character.ts';
import type { CharacterResult } from './character.ts';
import { characterCodeFor, decodeCharacter } from './character-code.ts';

export type EntryStatus = 'pending' | 'approved' | 'rejected';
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

  /** Adds a build to review. Throws a user-facing error when it can't enter the tier list. */
  submit(result: CharacterResult, userId: string, guildId?: string) {
    const problems = entryProblems(result);
    if (problems.length) throw new Error(`This build can't enter the tier list yet:\n- ${problems.join('\n- ')}`);
    const code = characterCodeFor(result);
    const character = { classId: result.class.id, name: result.name, userId };
    if (this.#entries.some(entry => entry.code === code && entry.status !== 'rejected')) {
      throw new Error('This build is already on the tier list or waiting for review.');
    }
    // A newer submission of the same character replaces one still waiting for review.
    this.#entries = this.#entries.filter(entry => !(sameCharacter(entry, character) && entry.status === 'pending'));
    const entry: TierEntry = {
      id: randomUUID().slice(0, 8), code, classId: result.class.id, name: result.name, userId, guildId,
      status: 'pending', submittedAt: new Date().toISOString(),
    };
    this.#entries.push(entry);
    this.#save();
    return entry;
  }

  /** Approves or rejects a pending entry. An approved build replaces the same character's earlier one. */
  review(id: string, approve: boolean, reviewerId: string) {
    const entry = this.get(id);
    if (!entry) throw new Error('That submission no longer exists.');
    if (entry.status !== 'pending') throw new Error(`That submission was already ${entry.status}.`);
    if (approve) {
      this.#entries = this.#entries.filter(other => !(other.status === 'approved' && sameCharacter(other, entry)));
    }
    Object.assign(entry, { status: approve ? 'approved' : 'rejected', reviewedAt: new Date().toISOString(), reviewerId });
    this.#save();
    return entry;
  }

  /** Takes an entry off the list. */
  remove(id: string) {
    const entry = this.get(id);
    if (!entry) throw new Error('That entry no longer exists.');
    this.#entries = this.#entries.filter(other => other !== entry);
    this.#save();
    return entry;
  }

  #save() {
    mkdirSync(dirname(this.#file), { recursive: true });
    const temporary = `${this.#file}.tmp`;
    writeFileSync(temporary, `${JSON.stringify({ entries: this.#entries }, null, 2)}\n`);
    renameSync(temporary, this.#file);
  }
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
