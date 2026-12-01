import { createContext, useContext, useEffect, useState } from 'react';
import { useAppStoreApi } from '../state/store';
import { type ShasChecker, type ShasOfPo, shasOfPo } from './shasChecker';

/** The SHAS check runs with the master-data check (doc 03 §4.12, AC-13.2, AC-18.4). */
export const SHAS_CHECK_MS = 30 * 60 * 1000;

export interface ShasContextValue {
  checker: ShasChecker | null;
  /** Raised after the check stored anything, so `useShasOfPo` reads again. */
  version: number;
}

/** Given by `App`; screen tests without one see no SHAS. */
export const ShasContext = createContext<ShasContextValue>({ checker: null, version: 0 });

export function useShasContext(): ShasContextValue {
  return useContext(ShasContext);
}

/**
 * Runs the SHAS check while a PSI is logged in: at once and whenever the PO list changes (a PO added, another
 * login), every 30 minutes, and when the connection comes back (doc 03 §4.12).
 */
export function useShasCheckLoop(
  checker: ShasChecker | null,
  enabled: boolean,
  listedPos: string,
): void {
  useEffect(() => {
    if (!checker || !enabled) return;
    const check = () => void checker.check();
    check();
    const timer = window.setInterval(check, SHAS_CHECK_MS);
    window.addEventListener('online', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', check);
    };
  }, [checker, enabled, listedPos]);
}

/** What IndexedDB holds for the PO's SHAS; `unknown` while it is read. Never waits for the network. */
export function useShasOfPo(po: string | undefined): ShasOfPo {
  const db = useAppStoreApi().db;
  const { version } = useShasContext();
  const [found, setFound] = useState<{ po: string; shas: ShasOfPo } | null>(null);

  useEffect(() => {
    if (!po) return;
    let current = true;
    shasOfPo(db, po)
      .then((shas) => {
        if (current) setFound({ po, shas });
      })
      .catch((error: unknown) => console.error(error));
    return () => {
      current = false;
    };
  }, [db, po, version]);

  return found && found.po === po ? found.shas : { state: 'unknown' };
}
