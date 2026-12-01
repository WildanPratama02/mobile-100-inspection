/**
 * App state, hydrated from the local database (doc 03 §4.3).
 *
 * The persistence rule: every action writes to IndexedDB first and changes the state only after the write
 * has resolved, so the screen never shows something a reload would lose (NFR-05, AC-06.2). Actions run one
 * at a time, so each tap is judged against the state left by the tap before it. Only the logged-in PSI's
 * data is ever loaded (AC-02.3). Totals, the defect ranking and findings are derived with `@m100/shared`, never stored.
 */
import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import {
  allDefects,
  applyEvent,
  buildSubmission,
  checkSubmit,
  correctDefect,
  countingMode,
  emptySession,
  endInspection,
  findings,
  noDefect,
  recordDefect,
  setDefectQty,
  setFindingQty,
  setNoDefect,
  setQtyInspection,
  setReworkApproved,
  replay,
  startInspection,
  submissionPhotos,
  takesPhotos,
  undo,
  type AreaMapEntry,
  type DefectId,
  type DefectReplacement,
  type InspectionType,
  type MappingIndex,
  type Po,
  type PoPartial,
  type Session,
  type SessionEvent,
  type SessionEventPayload,
  type SessionState,
  type SubmitBlock,
} from '@m100/shared';
import { sha256Hex } from '../app/sha256';
import {
  ApiError,
  isMasterData,
  type AuthApi,
  type MasterData,
  type MasterDataSource,
} from '../data/sources';
import * as repo from '../db/repo';
import {
  createDb,
  type Auth,
  type CorrectionRow,
  type M100Db,
  type OutboxRow,
  type PhotoRow,
  type PoRow,
  type View,
} from '../db/schema';

/** A tap on Home or the Defect screen (FR-06, FR-07, FR-08). */
interface CorrectionTarget {
  sessionId: string;
  expectedLastSeq: number;
}

export type TapCommand =
  | { type: 'START'; inspection: InspectionType }
  /** PSI lv.2 only (ADR-021). */
  | { type: 'NO_DEFECT' }
  /** SIMPAN in the NO DEFECT dialog (S6a): the new NO DEFECT total, PSI lv.2 only (ADR-023). */
  | { type: 'SET_NO_DEFECT'; qty: number }
  | { type: 'SET_QTY_INSPECTION'; qty: number }
  /** SIMPAN in REWORK AND APPROVED (FR-16, both levels); `null` saves it empty. */
  | { type: 'SET_REWORK_APPROVED'; qty: number | null }
  /** ADR-027: `soilingAreaId` is the soiling area chosen in S6b. */
  | { type: 'DEFECT'; entry: AreaMapEntry; soilingAreaId?: string }
  | (CorrectionTarget & {
      type: 'CORRECT_DEFECT';
      defectSeq: number;
      replacement: DefectReplacement | null;
    })
  | (CorrectionTarget & { type: 'SET_DEFECT_QTY'; entry: DefectReplacement; qty: number })
  | (CorrectionTarget & { type: 'SET_FINDING_QTY'; defectSeq: number; qty: number })
  | { type: 'END' }
  | { type: 'UNDO' };

/** A recorded tap: the session before and after it, so the screen can say what the tap did. */
export interface TapResult {
  before: SessionState;
  after: SessionState;
}

/** A photo as the camera step hands it over: a resized JPEG and its SHA-256 (doc 03 §4.5). */
export type Jpeg = Pick<PhotoRow, 'blob' | 'sha256'>;

/** The open session of one PO with its stored events, their reduction and its photos. */
export interface PoSession {
  session: Session;
  events: readonly SessionEvent[];
  state: SessionState;
  /**
   * One photo per defect (AC-10.5), PSI lv.2 only. A photo stays with its defect whatever its rank (AC-10.4),
   * also when the defect is undone; Home shows those of the defects in ALL DEFECT.
   */
  photos: Readonly<Partial<Record<DefectId, PhotoRow>>>;
}

export interface AppState {
  status: 'loading' | 'ready';
  auth: Auth | null;
  /** The PSI's POs, newest first. */
  pos: readonly PoRow[];
  /** Open sessions by PO number. */
  sessions: Readonly<Record<string, PoSession>>;
  /** The PSI's own sealed submissions, newest first (AC-11.3, doc 05 U14). */
  outbox: readonly OutboxRow[];
  /** Admin corrections of the PSI's sent submissions, by submission UUID (ADR-024, doc 03 §4.11). */
  corrections: Readonly<Record<string, CorrectionRow>>;
  view: View;
  /** This tablet's key from the setup link (doc 03 §4.9); `null` when the tablet is not set up. */
  deviceKey: string | null;
  /** The `/master-data` document (users, cells, area map); `null` until loaded or read from the cache (AC-13.1). */
  masterData: MasterData | null;
  /** When the copy was last confirmed current by the API, `200` or `304` (AC-13.4). */
  masterDataCheckedAt: string | null;
  /** `failed`: nothing could be loaded and nothing is cached (AC-01.4). */
  masterDataStatus: 'idle' | 'loading' | 'ready' | 'failed';
  /** The API's `code` for the last failed load (`DEVICE_KEY_INVALID` …), `null` for no answer or success. */
  masterDataProblem: string | null;

  // Arrow-typed so components can take them out of the state unbound.
  hydrate: () => Promise<void>;
  /** Stores the key of the setup link; it stays through logout (doc 03 §4.4). */
  saveDeviceKey: (key: string) => Promise<void>;
  /**
   * Shows the cached copy at once, then asks `source` with the cached ETag (doc 03 §4.7). Never rejects; `false`
   * when the API could not be asked or refused.
   */
  loadMasterData: (source: MasterDataSource) => Promise<boolean>;
  login: (auth: Auth) => Promise<void>;
  logout: () => Promise<void>;
  /**
   * `POST /auth/refresh` when fewer than 7 days remain, or always with `force` (doc 04 §2); resolves to the token
   * to use. `TOKEN_INVALID` logs the PSI out, keeping their data (AC-02.2); the PSI logs in again. Rejects when the
   * API can't be asked.
   */
  renewToken: (
    api: Pick<AuthApi, 'refresh'>,
    options?: { force?: boolean },
  ) => Promise<string | null>;
  addPo: (po: Po, partial: PoPartial | null) => Promise<void>;
  setPartial: (po: string, partial: PoPartial | null) => Promise<void>;
  removePo: (po: string) => Promise<void>;
  /** `null` when the tap is not allowed now (nothing is written). */
  tap: (po: string, command: TapCommand) => Promise<TapResult | null>;
  /** Attaches a photo to a recorded defect, replacing an earlier one (FR-10, AC-10.5). Never for PSI lv.1. */
  savePhoto: (po: string, defectId: DefectId, jpeg: Jpeg) => Promise<void>;
  /** HAPUS in the photo view (doc 05 §12.2). */
  removePhoto: (po: string, defectId: DefectId) => Promise<void>;
  /**
   * HAPUS in the HAPUS DATA DEFECT dialog: deletes all of the PO's open-session data (events and photos),
   * so its results are empty again. The session itself, the PO and sealed submissions stay (BR-07).
   */
  clearSessionData: (po: string) => Promise<void>;
  /**
   * KIRIM (FR-11.3, doc 03 §4.6): seals the PO's open session into the outbox and gives the PO a new empty
   * session; the partial stays (doc 05 U10). Rejects with `SubmitBlockedError` when a check of doc 05 §13.1
   * fails, and with `repo.SessionChangedError` when the stored session differs from the state; nothing is
   * written then.
   */
  submitPo: (po: string, mapping: Pick<MappingIndex, 'defect'>) => Promise<OutboxRow>;
  /** Reads the logged-in PSI's outbox and corrections again after the sender or the correction check changed them. */
  reloadOutbox: () => Promise<void>;
  setView: (patch: Partial<View>) => Promise<void>;
}

/** The store with its database, which the outbox sender reads too (`src/outbox/sender.ts`). */
export type AppStore = StoreApi<AppState> & { readonly db: M100Db };

/** SUBMIT PO was refused by a check before anything was written (doc 05 §13.1). */
export class SubmitBlockedError extends Error {
  constructor(readonly block: SubmitBlock) {
    super(`Submit blocked: ${block.kind}`);
    this.name = 'SubmitBlockedError';
  }
}

/**
 * The checks of doc 05 §13.1 for a PO's open session, in order; `null` when it can be submitted. PSI lv.2 needs a
 * photo of every defect in ALL DEFECT, as the payload's `photoRule: 'ALL'` promises (BR-04, ADR-022).
 */
export function submitBlock(
  level: Auth['level'],
  session: PoSession | undefined,
  mapping: Pick<MappingIndex, 'defect'>,
  po: Pick<PoRow, 'partial' | 'orderQty'>,
): SubmitBlock | null {
  const state = session?.state ?? emptySession(countingMode(level));
  return checkSubmit({
    po,
    state,
    level,
    top: allDefects(findings(state), mapping),
    photoRule: 'ALL',
    photographed: new Set(Object.keys(session?.photos ?? {})),
  });
}

/** The photos a KIRIM of this session submits (doc 04 §4.1), for the confirmation's "Foto" count too. */
export function photosToSubmit(level: Auth['level'], session: PoSession): PhotoRow[] {
  const stored = Object.values(session.photos).filter((p): p is PhotoRow => p !== undefined);
  return submissionPhotos(session.state, level, stored);
}

/** The token is renewed when fewer than 7 days of its 30 remain (doc 04 §2). */
export const RENEW_BEFORE_MS = 7 * 24 * 60 * 60 * 1000;

export function needsRenewal(auth: Auth, now: string): boolean {
  if (!auth.token || !auth.tokenExpiresAt) return false;
  return Date.parse(auth.tokenExpiresAt) - Date.parse(now) < RENEW_BEFORE_MS;
}

export const DEFAULT_VIEW: View = {
  screen: 'home',
  selectedPo: null,
  defectPath: { areaId: null, subAreaId: null, familyId: null },
};

type UserData = Pick<AppState, 'auth' | 'pos' | 'sessions' | 'outbox' | 'corrections' | 'view'>;

const LOGGED_OUT: UserData = {
  auth: null,
  pos: [],
  sessions: {},
  outbox: [],
  corrections: {},
  view: DEFAULT_VIEW,
};

function toPayload(
  state: SessionState,
  command: Exclude<TapCommand, { type: 'SET_DEFECT_QTY' | 'SET_FINDING_QTY' }>,
  po: PoRow,
): SessionEventPayload | null {
  switch (command.type) {
    case 'START':
      return startInspection(state, command.inspection, po);
    case 'NO_DEFECT':
      return noDefect(state, po);
    case 'SET_NO_DEFECT':
      return setNoDefect(state, command.qty, po);
    case 'SET_QTY_INSPECTION':
      return setQtyInspection(state, command.qty, po);
    case 'SET_REWORK_APPROVED':
      return setReworkApproved(state, command.qty);
    case 'DEFECT':
      return recordDefect(state, command.entry, command.soilingAreaId);
    case 'CORRECT_DEFECT':
      return correctDefect(state, command.defectSeq, command.replacement);
    case 'END':
      return endInspection(state);
    case 'UNDO':
      return undo(state);
  }
}

/**
 * The logged-in PSI's data in the factory and cell of the login (ADR-021); rows from before ADR-021 are claimed
 * for them first. Sessions replay with the PSI level's counting mode.
 */
async function loadUserData(db: M100Db, auth: Auth | null): Promise<UserData> {
  if (!auth) return LOGGED_OUT;
  const { username } = auth;
  await repo.claimUnscoped(db, auth);
  const [pos, open, outbox, view, corrections] = await Promise.all([
    repo.listPos(db, auth),
    repo.listOpenSessions(db, auth),
    repo.listOutbox(db, username),
    repo.getView(db, auth),
    repo.listCorrections(db, username),
  ]);
  const sessions: Record<string, PoSession> = {};
  for (const session of open) {
    const [events, photos] = await Promise.all([
      repo.listEvents(db, username, session.id),
      repo.listPhotos(db, session.id),
    ]);
    sessions[session.po] = {
      session,
      events,
      state: replay(events, countingMode(auth.level)),
      photos: Object.fromEntries(photos.map((p) => [p.defectId, p])),
    };
  }
  const restored = view ?? DEFAULT_VIEW;
  // A selection always names a listed PO (doc 05 §8.4).
  const selected = pos.some((p) => p.po === restored.selectedPo) ? restored.selectedPo : null;
  return {
    auth,
    pos,
    sessions,
    outbox,
    corrections: byUuid(corrections),
    view: { ...restored, selectedPo: selected },
  };
}

function byUuid(rows: readonly CorrectionRow[]): Record<string, CorrectionRow> {
  return Object.fromEntries(rows.map((r) => [r.submissionUuid, r]));
}

export function createAppStore(
  db: M100Db,
  now: () => string = () => new Date().toISOString(),
): AppStore {
  let queue: Promise<unknown> = Promise.resolve();
  /** Runs actions one after another; a failed action does not block the next. */
  function serial<T>(action: () => Promise<T>): Promise<T> {
    const result = queue.then(action);
    queue = result.catch(() => undefined);
    return result;
  }

  const store = createStore<AppState>()((set, get) => {
    function requireAuth(): Auth {
      const auth = get().auth;
      if (!auth) throw new Error('Not logged in');
      return auth;
    }

    function requireUser(): string {
      return requireAuth().username;
    }

    function emptyState(): SessionState {
      return emptySession(countingMode(requireAuth().level));
    }

    function setPhotos(
      po: string,
      change: (photos: PoSession['photos']) => PoSession['photos'],
    ): void {
      set((s) => {
        const current = s.sessions[po];
        if (!current) return {};
        return {
          sessions: { ...s.sessions, [po]: { ...current, photos: change(current.photos) } },
        };
      });
    }

    function requireSession(po: string): PoSession {
      const current = get().sessions[po];
      if (!current) throw new Error(`PO ${po} is not in the list`);
      return current;
    }

    return {
      status: 'loading',
      ...LOGGED_OUT,
      deviceKey: null,
      masterData: null,
      masterDataCheckedAt: null,
      masterDataStatus: 'idle',
      masterDataProblem: null,

      hydrate: () =>
        serial(async () => {
          const [data, deviceKey] = await Promise.all([
            repo.getAuth(db).then((auth) => loadUserData(db, auth)),
            repo.getDeviceKey(db),
          ]);
          set({ ...data, deviceKey, status: 'ready' });
        }),

      saveDeviceKey: (key) =>
        serial(async () => {
          await repo.saveDeviceKey(db, key);
          set({ deviceKey: key });
        }),

      // Outside `serial`: a slow refresh must never hold back a tap queued behind it (NFR-03).
      loadMasterData: async (source) => {
        if (!get().masterData) set({ masterDataStatus: 'loading' });
        let cached: Awaited<ReturnType<typeof repo.getMasterData>> = null;
        try {
          cached = await repo.getMasterData(db);
          if (cached && isMasterData(cached.document) && !get().masterData) {
            set({
              masterData: cached.document,
              masterDataCheckedAt: cached.fetchedAt,
              masterDataStatus: 'ready',
            });
          }
        } catch (error) {
          console.error(error);
        }
        const usable = cached && isMasterData(cached.document) ? cached : null;
        try {
          const answer = await source.get(usable?.etag ?? null);
          const checkedAt = now();
          if (answer === 'unchanged' && usable) {
            await repo.saveMasterData(db, { ...usable, fetchedAt: checkedAt });
            set({ masterDataCheckedAt: checkedAt, masterDataProblem: null });
          } else if (answer !== 'unchanged') {
            await repo.saveMasterData(db, {
              etag: answer.etag,
              fetchedAt: checkedAt,
              document: answer.document,
            });
            set({
              masterData: answer.document,
              masterDataCheckedAt: checkedAt,
              masterDataStatus: 'ready',
              masterDataProblem: null,
            });
          }
          return true;
        } catch (error) {
          console.error(error);
          set({ masterDataProblem: error instanceof ApiError ? error.code : null });
          if (!get().masterData) set({ masterDataStatus: 'failed' });
          return false;
        }
      },

      login: (auth) =>
        serial(async () => {
          await repo.saveAuth(db, auth);
          set({ ...(await loadUserData(db, auth)), status: 'ready' });
        }),

      logout: () =>
        serial(async () => {
          await repo.clearAuth(db);
          set({ ...LOGGED_OUT, status: 'ready' });
        }),

      // The request runs outside `serial`, so taps never wait for the network (NFR-03); only the write queues.
      renewToken: async (api, { force = false } = {}) => {
        const auth = get().auth;
        if (!auth?.token) return null;
        if (!force && !needsRenewal(auth, now())) return auth.token;
        const stillCurrent = () => {
          const current = get().auth;
          return current?.username === auth.username && current.token === auth.token
            ? current
            : null;
        };
        let renewed: Pick<Auth, 'token' | 'tokenExpiresAt'>;
        try {
          renewed = await api.refresh(auth.token);
        } catch (error) {
          if (error instanceof ApiError && error.code === 'TOKEN_INVALID') {
            await serial(async () => {
              if (!stillCurrent()) return;
              await repo.clearAuth(db);
              set({ ...LOGGED_OUT, status: 'ready' });
            });
          }
          throw error;
        }
        return serial(async () => {
          const current = stillCurrent();
          // Another login or logout came first; its token stands.
          if (!current) return get().auth?.token ?? null;
          const next: Auth = { ...current, ...renewed };
          await repo.saveAuth(db, next);
          set({ auth: next });
          return next.token;
        });
      },

      // ADD TO PO LIST also selects the PO (doc 05 §9.2).
      addPo: (po, partial) =>
        serial(async () => {
          const auth = requireAuth();
          const added = await repo.addPo(db, auth, po, partial, now());
          const view = { ...get().view, selectedPo: po.po };
          await repo.saveView(db, auth, view);
          set((s) => ({
            pos: [added.po, ...s.pos],
            sessions: {
              ...s.sessions,
              [po.po]: { session: added.session, events: [], state: emptyState(), photos: {} },
            },
            view,
          }));
        }),

      setPartial: (po, partial) =>
        serial(async () => {
          await repo.setPartial(db, requireAuth(), po, partial);
          set((s) => ({ pos: s.pos.map((p) => (p.po === po ? { ...p, partial } : p)) }));
        }),

      removePo: (po) =>
        serial(async () => {
          const auth = requireAuth();
          await repo.removePo(db, auth, po);
          let view = get().view;
          if (view.selectedPo === po) {
            view = { ...view, selectedPo: null };
            await repo.saveView(db, auth, view);
          }
          set((s) => {
            const sessions = { ...s.sessions };
            delete sessions[po];
            return { pos: s.pos.filter((p) => p.po !== po), sessions, view };
          });
        }),

      tap: (po, command) =>
        serial(async () => {
          const username = requireUser();
          const { session, state, events } = requireSession(po);
          const correction = 'expectedLastSeq' in command ? command : undefined;
          if (
            correction &&
            (session.id !== correction.sessionId ||
              (events.at(-1)?.seq ?? 0) !== correction.expectedLastSeq)
          ) {
            return null;
          }
          const listed = get().pos.find((p) => p.po === po);
          if (!listed) throw new Error(`PO ${po} is not in the list`);
          const payloads =
            command.type === 'SET_DEFECT_QTY'
              ? setDefectQty(state, command.entry, command.qty, listed)
              : command.type === 'SET_FINDING_QTY'
                ? setFindingQty(state, command.defectSeq, command.qty, listed)
                : [toPayload(state, command, listed)].filter((payload) => payload !== null);
          if (!payloads?.length) return null;

          const changedDefects = new Map<number, DefectId | undefined>();
          for (const payload of payloads) {
            if (payload.type === 'CORRECT_DEFECT') {
              changedDefects.set(payload.defectSeq, payload.replacement?.defectId);
            }
          }
          const discardPhotos: DefectId[] = [];
          if (changedDefects.size > 0) {
            const remaining = new Set(
              state.recorded.map((defect) =>
                defect.seq !== undefined && changedDefects.has(defect.seq)
                  ? changedDefects.get(defect.seq)
                  : defect.defectId,
              ),
            );
            const removed = new Set<DefectId>();
            for (const defect of state.recorded) {
              if (
                defect.seq !== undefined &&
                changedDefects.has(defect.seq) &&
                !remaining.has(defect.defectId)
              ) {
                removed.add(defect.defectId);
              }
            }
            discardPhotos.push(...removed);
          }
          const at = now();
          const saved = correction
            ? await repo.appendEvents(db, username, session.id, payloads, at, {
                expectedLastSeq: correction.expectedLastSeq,
                discardPhotos,
              })
            : [await repo.appendEvent(db, username, session.id, payloads[0]!, at)];
          const after = saved.reduce(applyEvent, state);
          set((s) => {
            const current = s.sessions[po];
            if (!current) return {};
            let photos = current.photos;
            if (discardPhotos.length > 0) {
              const remaining = { ...current.photos };
              for (const id of discardPhotos) delete remaining[id];
              photos = remaining;
            }
            return {
              sessions: {
                ...s.sessions,
                [po]: { ...current, events: [...current.events, ...saved], state: after, photos },
              },
            };
          });
          return { before: state, after };
        }),

      savePhoto: (po, defectId, jpeg) =>
        serial(async () => {
          const { username, level } = requireAuth();
          // AC-10.6: PSI lv.1 never stores a photo, whatever the screen offers.
          if (!takesPhotos(level)) throw new Error(`${level} does not take photos`);
          const { session, state } = requireSession(po);
          if (!state.recorded.some((d) => d.defectId === defectId)) {
            throw new Error(`${defectId} is not recorded on PO ${po}`);
          }
          const photo: PhotoRow = { sessionId: session.id, defectId, ...jpeg, takenAt: now() };
          await repo.putPhoto(db, username, photo);
          setPhotos(po, (photos) => ({ ...photos, [defectId]: photo }));
        }),

      removePhoto: (po, defectId) =>
        serial(async () => {
          const username = requireUser();
          const { session } = requireSession(po);
          await repo.deletePhoto(db, username, session.id, defectId);
          setPhotos(po, (photos) => {
            const rest = { ...photos };
            delete rest[defectId];
            return rest;
          });
        }),

      clearSessionData: (po) =>
        serial(async () => {
          const username = requireUser();
          const { session } = requireSession(po);
          await repo.clearSessionData(db, username, session.id);
          // The PO stays in the list with a fresh empty session (HAPUS only clears its data).
          set((s) => {
            const current = s.sessions[po];
            if (!current) return {};
            return {
              sessions: {
                ...s.sessions,
                [po]: { session: current.session, events: [], state: emptyState(), photos: {} },
              },
            };
          });
        }),

      submitPo: (po, mapping) =>
        serial(async () => {
          const auth = requireAuth();
          const current = requireSession(po);
          const listed = get().pos.find((p) => p.po === po);
          if (!listed) throw new Error(`PO ${po} is not in the list`);
          const block = submitBlock(auth.level, current, mapping, listed);
          if (block) throw new SubmitBlockedError(block);

          // The submission is serialised once, here, and that string is what is ever sent (doc 03 §4.6).
          const submissionUuid = crypto.randomUUID();
          const sealedAt = now();
          const photos = photosToSubmit(auth.level, current);
          const payloadJson = JSON.stringify(
            buildSubmission({
              submissionUuid,
              sealedAt,
              appVersion: __APP_VERSION__,
              user: { username: auth.username, level: auth.level },
              cell: { factory: auth.factory, cell: auth.cell },
              po,
              partial: listed.partial,
              state: current.state,
              photos,
            }),
          );
          const item: OutboxRow = {
            submissionUuid,
            po,
            sealedAt,
            payloadJson,
            payloadSha256: await sha256Hex(payloadJson),
            authorUsername: auth.username,
            authorToken: auth.token,
            authorTokenExpiresAt: auth.tokenExpiresAt,
            state: 'waiting',
            attempts: 0,
            nextAttemptAt: sealedAt,
            lastAttemptAt: null,
            problem: null,
            problemErrors: [],
            displayNo: null,
            sentAt: null,
          };
          const session = await repo.sealSession(db, {
            username: auth.username,
            sessionId: current.session.id,
            lastSeq: current.events.at(-1)?.seq ?? 0,
            item,
            photos,
            at: sealedAt,
          });
          // Home shows the new empty session at once (AC-04.2); the outbox sender takes the item from here.
          set((s) => ({
            sessions: {
              ...s.sessions,
              [po]: { session, events: [], state: emptyState(), photos: {} },
            },
            outbox: [item, ...s.outbox],
          }));
          return item;
        }),

      // Outside `serial`: the sender's changes never hold back a tap (NFR-03); it only reads.
      reloadOutbox: async () => {
        const username = get().auth?.username;
        if (!username) return;
        const [outbox, corrections] = await Promise.all([
          repo.listOutbox(db, username),
          repo.listCorrections(db, username),
        ]);
        // A logout or another login came first; its list stands.
        if (get().auth?.username === username) set({ outbox, corrections: byUuid(corrections) });
      },

      setView: (patch) =>
        serial(async () => {
          const view = { ...get().view, ...patch };
          await repo.saveView(db, requireAuth(), view);
          set({ view });
        }),
    };
  });
  return Object.assign(store, { db });
}

/**
 * Whether a PO's open session holds recorded taps. Such a PO can't be removed (`repo.removePo`, AC-03.4) and
 * LOGOUT warns about it (AC-02.2). A photo is only taken of a recorded defect, so it needs no check here.
 */
export function hasOpenData(session: PoSession | undefined): boolean {
  return (session?.events.length ?? 0) > 0;
}

/** POs whose open session holds recorded taps (AC-02.2). */
export function unsubmittedCount(state: Pick<AppState, 'sessions'>): number {
  return Object.values(state.sessions).filter(hasOpenData).length;
}

/** Submissions still on their way, Menunggu + Mengirim (AC-11.3, doc 05 G11, U15); Gagal is not waiting. */
export function waitingCount(state: Pick<AppState, 'outbox'>): number {
  return state.outbox.filter((o) => o.state === 'waiting' || o.state === 'sending').length;
}

/** The selected PO (doc 05 §8.4); its row is the stored object, so it is a stable selector result. */
export function selectedPo(state: Pick<AppState, 'pos' | 'view'>): PoRow | null {
  return state.pos.find((p) => p.po === state.view.selectedPo) ?? null;
}

let appStore: AppStore | undefined;

/** The app's store on the `m100` database, created on first use. */
export function getAppStore(): AppStore {
  appStore ??= createAppStore(createDb());
  return appStore;
}

/** Lets tests give the screens their own store; the app uses `getAppStore()`. */
export const AppStoreContext = createContext<AppStore | null>(null);

export function useAppStoreApi(): AppStore {
  return useContext(AppStoreContext) ?? getAppStore();
}

export function useAppStore<T>(selector: (state: AppState) => T): T {
  return useStore(useAppStoreApi(), selector);
}
