import { useCallback, useEffect, useMemo, useState } from 'react';
import { createApiSources } from './api/apiSources';
import { DataSourcesContext, useDataSources } from './app/dataSources';
import { useOnline } from './app/useOnline';
import { balanceChecking, usePoInspectionHistory } from './data/poInspectionHistory';
import './app/app.css';
import { useApplyUpdateWhenIdle } from './app/appUpdate';
import { MappingContext, mappingOf } from './app/mapping';
import { ToastProvider } from './app/toast';
import { useMasterDataRefresh } from './app/useMasterDataRefresh';
import { useWakeLock } from './app/useWakeLock';
import type { DataSources } from './data/sources';
import { createCorrectionChecker } from './outbox/corrections';
import { createOutboxSender } from './outbox/sender';
import { createShasChecker } from './shas/shasChecker';
import { ShasContext, useShasCheckLoop, useShasContext } from './shas/useShas';
import {
  CorrectionCheckerContext,
  OutboxSenderContext,
  useCorrectionChecker,
  useCorrectionCheckLoop,
  useFailedOutboxToast,
  useOutboxSender,
  useOutboxSenderLoop,
} from './outbox/useOutboxSender';
import { DefectScreen } from './screens/DefectScreen';
import { HomeScreen } from './screens/HomeScreen';
import { LoginScreen } from './screens/LoginScreen';
import { SETUP_PATH } from './app/setupLink';
import { NotRegisteredScreen, SetupScreen } from './screens/SetupScreen';
import { StartScreen } from './screens/StartScreen';
import {
  AppStoreContext,
  getAppStore,
  selectedPo,
  useAppStore,
  useAppStoreApi,
  type AppStore,
} from './state/store';

export interface AppProps {
  /** Tests pass their own; the app uses `getAppStore()` and the API. */
  store?: AppStore;
  sources?: DataSources;
}

export function App({ store, sources }: AppProps) {
  const appStore = store ?? getAppStore();
  const dataSources = useMemo(() => sources ?? createApiSources(appStore), [sources, appStore]);
  // One sender per tablet: every author's items, each with its author's token (doc 03 §4.4).
  const sender = useMemo(
    () =>
      createOutboxSender({
        db: appStore.db,
        deviceKey: () => appStore.getState().deviceKey,
        refresh: (token) => dataSources.auth.refresh(token),
        onChange: () => void appStore.getState().reloadOutbox().catch(console.error),
      }),
    [appStore, dataSources],
  );
  // Admin corrections of sent submissions (ADR-024, doc 03 §4.11).
  const checker = useMemo(
    () =>
      createCorrectionChecker({
        db: appStore.db,
        deviceKey: () => appStore.getState().deviceKey,
        onChange: () => void appStore.getState().reloadOutbox().catch(console.error),
      }),
    [appStore],
  );
  // SHAS of the listed POs (ADR-028, doc 03 §4.12); `shasVersion` makes Home read what the check stored.
  const [shasVersion, setShasVersion] = useState(0);
  const shasChecker = useMemo(
    () =>
      createShasChecker({
        db: appStore.db,
        deviceKey: () => appStore.getState().deviceKey,
        token: () => appStore.getState().auth?.token ?? null,
        pos: () => appStore.getState().pos.map((p) => p.po),
        onChange: () => setShasVersion((v) => v + 1),
      }),
    [appStore],
  );
  const shas = useMemo(
    () => ({ checker: shasChecker, version: shasVersion }),
    [shasChecker, shasVersion],
  );
  return (
    <DataSourcesContext.Provider value={dataSources}>
      <AppStoreContext.Provider value={appStore}>
        <OutboxSenderContext.Provider value={sender}>
          <CorrectionCheckerContext.Provider value={checker}>
            <ShasContext.Provider value={shas}>
              <ToastProvider>
                <Screens />
              </ToastProvider>
            </ShasContext.Provider>
          </CorrectionCheckerContext.Provider>
        </OutboxSenderContext.Provider>
      </AppStoreContext.Provider>
    </DataSourcesContext.Provider>
  );
}

/**
 * Which full screen shows (doc 05 §2): the setup page at `/setup` (S0); a tablet without a device key gets only
 * the "not registered" screen; logged in → Home, or the Defect screen if the PSI was on it; otherwise Login, or
 * Start while master data loads. The screen stays on while any inspection is active (G10).
 */
function Screens() {
  const store = useAppStoreApi();
  const sources = useDataSources();
  const [onSetup] = useState(() => window.location.pathname === SETUP_PATH);
  const [storageFailed, setStorageFailed] = useState(false);
  const status = useAppStore((s) => s.status);
  const deviceKey = useAppStore((s) => s.deviceKey);
  const auth = useAppStore((s) => s.auth);
  const masterData = useAppStore((s) => s.masterData);
  const masterDataStatus = useAppStore((s) => s.masterDataStatus);
  const masterDataProblem = useAppStore((s) => s.masterDataProblem);
  const screen = useAppStore((s) => s.view.screen);
  const po = useAppStore(selectedPo);
  const online = useOnline();
  const outbox = useAppStore((s) => s.outbox);
  const corrections = useAppStore((s) => s.corrections);
  const sent = outbox
    .filter((item) => item.po === po?.po && item.state === 'sent')
    .map((item) => item.submissionUuid)
    .join(',');
  const revisions = Object.values(corrections)
    .map((item) => `${item.submissionUuid}:${item.revisionNo}`)
    .join(',');
  const inspectionHistory = usePoInspectionHistory(
    store.db,
    auth ? po?.po : undefined,
    sources.pos.inspectionHistory,
    online,
    `${sent}|${revisions}|${screen}`,
  );
  const inspecting = useAppStore((s) =>
    Object.values(s.sessions).some((session) => session.state.active),
  );
  const mapping = useMemo(() => mappingOf(masterData), [masterData]);
  useWakeLock(inspecting);
  // A new version takes over only on Login, or on Home with no inspection active (doc 03 §4.8).
  useApplyUpdateWhenIdle(status !== 'loading' && (!auth || (screen !== 'defect' && !inspecting)));
  // Cached copy at once, refreshed in the background (doc 05 §6 warm start).
  useMasterDataRefresh(!onSetup && status === 'ready' && deviceKey !== null);
  // Sealed submissions go while the app is open, logged in or not (doc 03 §4.6).
  const sender = useOutboxSender();
  useOutboxSenderLoop(sender, !onSetup && status === 'ready' && deviceKey !== null);
  useCorrectionCheckLoop(
    useCorrectionChecker(),
    sender,
    !onSetup && status === 'ready' && deviceKey !== null,
  );
  useFailedOutboxToast();
  const listedPos = useAppStore((s) => s.pos.map((p) => p.po).join(','));
  useShasCheckLoop(
    useShasContext().checker,
    !onSetup && status === 'ready' && deviceKey !== null && auth !== null,
    `${auth?.username ?? ''}|${auth?.cell ?? ''}|${listedPos}`,
  );

  const hydrate = useCallback(() => {
    // Restore the device key and the logged-in PSI's POs, sessions and screen from IndexedDB (doc 03 §4.3).
    store
      .getState()
      .hydrate()
      .catch((error: unknown) => {
        console.error(error);
        setStorageFailed(true);
      });
  }, [store]);
  useEffect(hydrate, [hydrate]);

  if (onSetup) return <SetupScreen />;
  if (status === 'loading') {
    return (
      <StartScreen
        failed={storageFailed}
        problem="LOCAL_DATA_UNAVAILABLE"
        onRetry={() => {
          setStorageFailed(false);
          hydrate();
        }}
      />
    );
  }
  if (!deviceKey) return <NotRegisteredScreen />;
  return (
    <MappingContext.Provider value={mapping}>
      {auth && screen === 'defect' && po ? (
        // The Defect screen needs a selected PO (doc 05 §11); without one the PSI is back on Home.
        <DefectScreen
          po={po}
          balance={balanceChecking(po.po, po.orderQty, inspectionHistory, outbox, corrections)}
        />
      ) : auth ? (
        <HomeScreen
          auth={auth}
          inspectionHistory={inspectionHistory}
          fetchInspectionHistory={sources.pos.inspectionHistory}
        />
      ) : masterData ? (
        <LoginScreen data={masterData} />
      ) : (
        <StartScreen
          failed={masterDataStatus === 'failed'}
          problem={masterDataProblem}
          onRetry={() => void store.getState().loadMasterData(sources.masterData)}
        />
      )}
    </MappingContext.Provider>
  );
}
