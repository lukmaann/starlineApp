
import React, { useState, useEffect, useRef } from 'react';
import Navigation from './components/Navigation';
import Scanner from './pages/Scanner';
import Dealers from './pages/Dealers';
import Settlements from './pages/Settlements';
import OldBatteryReturns from './pages/OldBatteryReturns';
import Controls from './pages/Controls';
import Login from './pages/Login';
import Backup from './pages/Backup';
import DatabaseSelector from './pages/DatabaseSelector';
import DatabaseManagement from './pages/DatabaseManagement';
import Batches from './pages/Batches';
import ManufacturingHub from './factory_operations/ManufacturingHub';
import GlobalAnalytics from './components/GlobalAnalytics';
import { Database } from './db';
import { Download, Database as DatabaseIcon, Clock, Zap, Battery, BatteryCharging, Activity, Cpu, Wifi, Lock, KeyRound, Loader2, CheckCircle2, Sparkles, RefreshCw, X } from 'lucide-react';
import { Toaster } from './components/ui/sonner';
import { Dialog, DialogContent, DialogTitle } from './components/ui/dialog';
import { toast } from "sonner";
import { useNavigationHistory } from './hooks/useNavigationHistory';
import NavigationControls from './components/NavigationControls';
import { AuthSession } from './utils/AuthSession';
import { playOutcomeSound } from './utils/notifications';
import NotificationBell from './components/NotificationBell';
import ShortcutsModal from './components/ShortcutsModal';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import BackupReminderBanner from './components/BackupReminderBanner';
import { BatteryStatus } from './types';

type PendingDealerTarget = {
  dealerId: string;
  batteryId: string;
  status: BatteryStatus;
  isExpired: boolean;
};

type UpdateState = {
  status: 'disabled' | 'checking' | 'available' | 'up-to-date' | 'downloading' | 'downloaded' | 'error';
  message?: string;
  version?: string;
  releaseDate?: string;
  releaseName?: string | null;
  progress?: number;
  updatedAt?: string;
};

const UPDATE_READY_STATUSES: UpdateState['status'][] = ['available', 'downloading', 'downloaded', 'error'];
const POST_INSTALL_FLAG_KEY = 'starline-pending-update-celebration';

const App: React.FC = () => {
  const {
    activeTab,
    history,
    historyIndex,
    navigate,
    goBack,
    goForward,
    clearHistory,
    savePageState,
    getPageState,
    reset: resetNavigation
  } = useNavigationHistory('scanner');

  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [user, setUser] = useState<import('./types').User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pendingSearch, setPendingSearch] = useState<string | null>(null);
  const [pendingDealerTarget, setPendingDealerTarget] = useState<PendingDealerTarget | null>(null);
  const [pendingDealerProfileId, setPendingDealerProfileId] = useState<string | null>(null);
  const [isDbReady, setIsDbReady] = useState(false);
  const [sessionCountdown, setSessionCountdown] = useState<number | null>(null);
  const [sessionRemainingSeconds, setSessionRemainingSeconds] = useState(0);
  const [showKeepAliveAuth, setShowKeepAliveAuth] = useState(false);
  const [isSessionExpiredLock, setIsSessionExpiredLock] = useState(false);
  const [keepAlivePassword, setKeepAlivePassword] = useState('');
  const [keepAliveError, setKeepAliveError] = useState('');
  const [isKeepAliveLoading, setIsKeepAliveLoading] = useState(false);
  const [updateState, setUpdateState] = useState<UpdateState | null>(null);
  const [showUpdateNotice, setShowUpdateNotice] = useState(false);
  const [showUpdateCelebration, setShowUpdateCelebration] = useState(false);
  const [celebrationVersion, setCelebrationVersion] = useState<string | null>(null);

  const isAdmin = user?.role === 'ADMIN';

  const [showDbNotification, setShowDbNotification] = useState(false);
  const [dbNotificationData, setDbNotificationData] = useState<{ isSSD: boolean, path: string } | null>(null);
  const storageNoticeRef = useRef<HTMLDivElement | null>(null);
  const previousUpdateStatusRef = useRef<UpdateState['status'] | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    if (type === 'error') {
      playOutcomeSound('error');
      toast.error(message);
      return;
    }

    if (type === 'info') {
      toast(message);
      return;
    }

    playOutcomeSound('success');
    toast.success(message);
  };

  const playUpdateTone = (mode: 'notice' | 'celebration') => {
    try {
      const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextCtor) return;

      const context = audioContextRef.current ?? new AudioContextCtor();
      audioContextRef.current = context;

      if (context.state === 'suspended') {
        context.resume().catch(() => undefined);
      }

      const now = context.currentTime;
      const notes = mode === 'celebration'
        ? [523.25, 659.25, 783.99]
        : [523.25, 659.25];

      notes.forEach((frequency, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();

        oscillator.type = mode === 'celebration' ? 'triangle' : 'sine';
        oscillator.frequency.setValueAtTime(frequency, now + index * 0.12);

        gain.gain.setValueAtTime(0.0001, now + index * 0.12);
        gain.gain.exponentialRampToValueAtTime(mode === 'celebration' ? 0.07 : 0.05, now + index * 0.12 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.12 + 0.24);

        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(now + index * 0.12);
        oscillator.stop(now + index * 0.12 + 0.26);
      });
    } catch (error) {
      console.error('Failed to play update tone', error);
    }
  };

  const triggerHubSearch = (serial: string) => {
    setPendingSearch(serial);
    navigate('scanner');
  };

  const openDealerDetail = (dealerId: string, batteryId: string, status: BatteryStatus, isExpired: boolean) => {
    setPendingDealerTarget({ dealerId, batteryId, status, isExpired });
    navigate('dealers');
  };

  const openDealerProfile = (dealerId: string) => {
    setPendingDealerProfileId(dealerId);
    navigate('dealers');
  };

  useEffect(() => {
    const init = async () => {
      // Check for stored DB config
      const storedConfig = localStorage.getItem('dbConfig');
      if (storedConfig) {
        try {
          const config = JSON.parse(storedConfig);
          const res = await Database.switchDatabase(config.type, config.path);
          if (res.success) {
            setIsDbReady(true);
            const authUser = AuthSession.getCurrentUser();
            if (authUser) {
              setIsLoggedIn(true);
              setUser(authUser);
            }
            await Database.init();
            const configuredSessionTimeout = await Database.getConfig('starline_session_timeout_minutes');
            AuthSession.setSessionTimeoutMinutes(configuredSessionTimeout ? parseInt(configuredSessionTimeout, 10) : 45);
            AuthSession.initialize();
          } else {
            // Config invalid or drive missing - show selector
            setIsDbReady(false);
          }
        } catch (e) {
          console.error("DB Init Failed", e);
          setIsDbReady(false);
        }
      } else {
        // No config - show selector
        setIsDbReady(false);
      }
      setIsLoading(false);
    };
    init();

    const handleNotify = (e: any) => {
      const { message, type } = e.detail;
      showToast(message, type || 'success');
    };


    const handleSessionExpired = () => setIsSessionExpiredLock(true);

    window.addEventListener('app-notify' as any, handleNotify);

    window.addEventListener('session-expired' as any, handleSessionExpired);

    const handleAppRefresh = () => {
      setIsRefreshing(true);
      setTimeout(() => {
        window.location.reload();
      }, 1000); // 20ms refresh effect as requested
    };
    window.addEventListener('app-refresh' as any, handleAppRefresh);

    const handleUpdaterStatus = (event: Event) => {
      const customEvent = event as CustomEvent<UpdateState>;
      setUpdateState(customEvent.detail);
    };
    window.addEventListener('updater-status', handleUpdaterStatus as EventListener);

    // Countdown ticker — updates every second when session is near expiry
    const countdownTick = setInterval(() => {
      if (AuthSession.isValid()) {
        const secs = AuthSession.getSecondsUntilExpiry();
        setSessionRemainingSeconds(secs > 0 ? secs : 0);
        const threshold = AuthSession.getWarningThresholdSeconds();
        setSessionCountdown(secs <= threshold ? secs : null);
      } else {
        setSessionCountdown(null);
      }
    }, 1000);

    return () => {
      window.removeEventListener('app-notify' as any, handleNotify);

      window.removeEventListener('session-expired' as any, handleSessionExpired);
      window.removeEventListener('app-refresh' as any, handleAppRefresh);
      window.removeEventListener('updater-status', handleUpdaterStatus as EventListener);
      clearInterval(countdownTick);
    };
  }, []);

  useEffect(() => {
    if (!window.electronAPI?.updater) return;

    window.electronAPI.updater.getStatus()
      .then((status) => setUpdateState(status))
      .catch((error) => {
        console.error('Failed to fetch updater status', error);
      });
  }, []);

  useEffect(() => {
    if (!updateState) return;

    const previousStatus = previousUpdateStatusRef.current;
    const statusChanged = previousStatus !== updateState.status;

    if (UPDATE_READY_STATUSES.includes(updateState.status) && (statusChanged || previousStatus === null)) {
      setShowUpdateNotice(true);
      if (statusChanged && (updateState.status === 'available' || updateState.status === 'downloaded' || updateState.status === 'error')) {
        playUpdateTone('notice');
      }
    }

    if (updateState.status === 'up-to-date') {
      const pendingCelebration = localStorage.getItem(POST_INSTALL_FLAG_KEY);
      if (pendingCelebration) {
        try {
          const parsed = JSON.parse(pendingCelebration);
          setCelebrationVersion(parsed.version || updateState.version || null);
        } catch {
          setCelebrationVersion(updateState.version || null);
        }
        setShowUpdateCelebration(true);
        localStorage.removeItem(POST_INSTALL_FLAG_KEY);
        if (statusChanged) {
          playUpdateTone('celebration');
        }
      }
    }

    previousUpdateStatusRef.current = updateState.status;
  }, [updateState]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (!showDbNotification || !storageNoticeRef.current) return;
      const target = event.target as Node;
      if (!storageNoticeRef.current.contains(target)) {
        setShowDbNotification(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [showDbNotification]);

  const handleLogoutClick = () => {
    AuthSession.clearSession();
    window.location.reload();
  };

  const handleDownloadUpdate = async () => {
    if (!window.electronAPI?.updater) return;

    const result = await window.electronAPI.updater.downloadUpdate();
    if (!result.success) {
      toast.error(result.message || 'Failed to start update download');
    }
  };

  const handleCheckUpdates = async () => {
    if (!window.electronAPI?.updater) return;

    try {
      await window.electronAPI.updater.checkForUpdates();
    } catch (error: any) {
      toast.error(error?.message || 'Failed to check for updates');
    }
  };

  const handleInstallUpdate = async () => {
    if (!window.electronAPI?.updater) return;

    localStorage.setItem(POST_INSTALL_FLAG_KEY, JSON.stringify({
      version: updateState?.version || null,
      queuedAt: new Date().toISOString(),
    }));

    const result = await window.electronAPI.updater.quitAndInstall();
    if (!result.success) {
      localStorage.removeItem(POST_INSTALL_FLAG_KEY);
      toast.error(result.message || 'No update is ready to install');
    }
  };

  const dismissCelebration = () => {
    setShowUpdateCelebration(false);
    setCelebrationVersion(null);
  };

  const getUpdateAccent = (status: UpdateState['status']) => {
    if (status === 'error') {
      return {
        banner: 'from-rose-500 via-rose-400 to-orange-300',
        glow: 'shadow-rose-200/70',
        iconWrap: 'bg-rose-50 border-rose-100 text-rose-500',
        pill: 'bg-rose-50 text-rose-700',
        progress: 'from-rose-500 to-orange-400',
        button: 'linear-gradient(135deg, #be123c 0%, #ea580c 100%)',
      };
    }

    if (status === 'downloaded') {
      return {
        banner: 'from-emerald-500 via-teal-400 to-sky-400',
        glow: 'shadow-emerald-200/70',
        iconWrap: 'bg-emerald-50 border-emerald-100 text-emerald-600',
        pill: 'bg-emerald-50 text-emerald-700',
        progress: 'from-emerald-500 to-sky-400',
        button: 'linear-gradient(135deg, #047857 0%, #0f766e 100%)',
      };
    }

    return {
      banner: 'from-slate-900 via-slate-800 to-blue-700',
      glow: 'shadow-slate-200/80',
      iconWrap: 'bg-blue-50 border-blue-100 text-blue-600',
      pill: 'bg-blue-50 text-blue-700',
      progress: 'from-slate-900 to-blue-500',
      button: 'linear-gradient(135deg, #0f172a 0%, #1d4ed8 100%)',
    };
  };

  const getUpdateHeading = (state: UpdateState) => {
    if (state.status === 'available') return `Version ${state.version || 'available'} is ready`;
    if (state.status === 'downloading') return 'Preparing your update';
    if (state.status === 'downloaded') return `Version ${state.version || ''} is ready to install`.trim();
    if (state.status === 'error') return 'We could not finish the update';
    return 'App update';
  };

  const getUpdateSubtext = (state: UpdateState) => {
    if (state.status === 'available') return state.message || 'A new version is available for Starline Enterprise.';
    if (state.status === 'downloading') return state.message || 'Please keep the app open while the download finishes.';
    if (state.status === 'downloaded') return state.message || 'Restart once and we will install the latest version for you.';
    if (state.status === 'error') return state.message || 'Please try again in a moment.';
    return state.message || '';
  };

  const handleKeepAliveAttempt = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsKeepAliveLoading(true);
    setKeepAliveError('');

    try {
      if (!user?.username) {
         throw new Error('No active user found');
      }

      const authUser = await Database.authenticateUser(user.username, keepAlivePassword);

      if (authUser) {
        AuthSession.refreshSession();
        setSessionCountdown(null);
        setKeepAlivePassword('');
        setShowKeepAliveAuth(false);
        setIsSessionExpiredLock(false);
        toast.success('Session Restored');
      } else {
        setKeepAliveError('Incorrect Password');
        setKeepAlivePassword('');
        toast.error('Incorrect Password');
      }
    } catch (err) {
      setKeepAliveError('Error');
      toast.error('Verification Failed');
    } finally {
      setIsKeepAliveLoading(false);
    }
  };

  const renderContent = () => {

    switch (activeTab) {
      case 'scanner':
        return (
          <Scanner
            initialSearch={pendingSearch}
            onSearchHandled={() => setPendingSearch(null)}
            initialState={getPageState('scanner')}
            onStateChange={(s) => savePageState('scanner', s)}
            active={activeTab === 'scanner'}
            onOpenDealers={openDealerDetail}
            onOpenDealerProfile={openDealerProfile}
          />
        );
      case 'dealers':
        return (
          <Dealers
            onNavigateToHub={(serial) => {
              setPendingSearch(serial);
              navigate('scanner');
            }}
            initialState={getPageState('dealers')}
            onStateChange={(s) => savePageState('dealers', s)}
            active={activeTab === 'dealers'}
            pendingDealerTarget={pendingDealerTarget}
            onPendingDealerHandled={() => setPendingDealerTarget(null)}
            pendingDealerProfileId={pendingDealerProfileId}
            onPendingDealerProfileHandled={() => setPendingDealerProfileId(null)}
          />
        );
      case 'settlements':
        return isAdmin ? (
          <Settlements
            onNavigateToHub={(serial) => {
              setPendingSearch(serial);
              navigate('scanner');
            }}
          />
        ) : <Scanner initialSearch={null} onSearchHandled={() => { }} initialState={null} onStateChange={() => { }} active={true} onOpenDealers={openDealerDetail} onOpenDealerProfile={openDealerProfile} />;

      case 'old-battery-returns':
        return isAdmin ? <OldBatteryReturns /> : <Scanner initialSearch={null} onSearchHandled={() => { }} initialState={null} onStateChange={() => { }} active={true} onOpenDealers={openDealerDetail} onOpenDealerProfile={openDealerProfile} />;

      case 'controls':
        return isAdmin ? <Controls active={activeTab === 'controls'} /> : <Scanner initialSearch={null} onSearchHandled={() => { }} initialState={null} onStateChange={() => { }} active={true} onOpenDealers={openDealerDetail} onOpenDealerProfile={openDealerProfile} />;

      case 'batches':
        return <Batches
          onNavigateToHub={(serial) => {
            setPendingSearch(serial);
            navigate('scanner');
          }}
        />;

      case 'manufacturing':
        return isAdmin ? <ManufacturingHub active={activeTab === 'manufacturing'} userRole={user?.role} /> : <Scanner initialSearch={null} onSearchHandled={() => { }} initialState={null} onStateChange={() => { }} active={true} onOpenDealers={openDealerDetail} onOpenDealerProfile={openDealerProfile} />;

      case 'database-management':
        return isAdmin ? <DatabaseManagement /> : <Scanner initialSearch={null} onSearchHandled={() => { }} initialState={null} onStateChange={() => { }} active={true} onOpenDealers={openDealerDetail} onOpenDealerProfile={openDealerProfile} />;

      case 'backup':
        return isAdmin ? <Backup /> : <Scanner initialSearch={null} onSearchHandled={() => { }} initialState={null} onStateChange={() => { }} active={true} onOpenDealers={openDealerDetail} onOpenDealerProfile={openDealerProfile} />;

      case 'analytics':
        return isAdmin ? <GlobalAnalytics /> : <Scanner initialSearch={null} onSearchHandled={() => { }} initialState={null} onStateChange={() => { }} active={true} onOpenDealers={openDealerDetail} onOpenDealerProfile={openDealerProfile} />;

      default:
        return null;
    }
  };

  const getTabLabel = (tab: string) => {
    switch (tab) {
      case 'scanner':
        return 'Hub Trace';
      case 'dealers':
        return 'Dealers';
      case 'settlements':
        return 'Settlements';
      case 'old-battery-returns':
        return 'Old Battery Returns';
      case 'controls':
        return 'Settings';
      case 'batches':
        return 'Batches';
      case 'manufacturing':
        return 'Factory Operations';
      case 'database-management':
        return 'Database Management';
      case 'backup':
        return 'Backup';
      case 'analytics':
        return 'Analytics';
      default:
        return tab;
    }
  };

  // Keyboard shortcuts — must be before any early returns (Rules of Hooks)
  const { showHelp, setShowHelp } = useKeyboardShortcuts(navigate, isLoggedIn);

  if (isLoading || isRefreshing) return (
    <div className="min-h-screen bg-white flex flex-col items-center justify-center animate-in fade-in duration-300">
      <div className="flex flex-col items-center gap-4">
        <div className="w-10 h-10 border-2 border-slate-100 border-t-slate-400 rounded-full animate-spin"></div>
        <span className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">{isRefreshing ? 'Refreshing' : 'Synchronizing'}</span>
      </div>
    </div>
  );

  if (!isDbReady) return <DatabaseSelector onComplete={() => {
    setIsDbReady(true);
    // Determine if we need to log in (if we just switched DBs, maybe we stay logged out or check persistence)
    // For now, let's assume switching DB requires re-login or check
    const auth = localStorage.getItem('starline_auth');
    if (auth === 'true') setIsLoggedIn(true);
  }} />;

  if (!isLoggedIn) return <Login onLogin={() => {
    const authUser = AuthSession.getCurrentUser();
    setIsLoggedIn(true);
    setUser(authUser);

    // Show database notification for Admin
    if (authUser?.role === 'ADMIN') {
      const dbConfigStr = localStorage.getItem('dbConfig');
      if (dbConfigStr) {
        try {
          const config = JSON.parse(dbConfigStr);
          const isSSD = config.type === 'EXTERNAL';

          setDbNotificationData({ isSSD, path: config.path || 'Internal Storage' });
          setShowDbNotification(true);
          setTimeout(() => setShowDbNotification(false), 3000);
        } catch (e) {
          // ignore parsing error
        }
      }
    }
  }} />;

  return (
    <div className="flex h-screen bg-white text-slate-900 antialiased overflow-hidden">
      <Navigation activeTab={activeTab} setActiveTab={navigate} userRole={user?.role} />

      <div className="flex-1 flex flex-col overflow-hidden relative bg-slate-50/30">
        {/* Scattered background icons */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden z-0">
          <Zap size={200} className="absolute text-blue-400 opacity-[0.04]" style={{ top: '-5%', left: '-2%', transform: 'rotate(-15deg)' }} />
          <Zap size={110} className="absolute text-slate-400 opacity-[0.04]" style={{ top: '20%', right: '4%', transform: 'rotate(20deg)' }} />
          <Zap size={75} className="absolute text-blue-500 opacity-[0.05]" style={{ bottom: '20%', left: '6%', transform: 'rotate(-8deg)' }} />
          <Zap size={55} className="absolute text-slate-500 opacity-[0.03]" style={{ top: '55%', right: '20%', transform: 'rotate(30deg)' }} />
          <BatteryCharging size={160} className="absolute text-blue-300 opacity-[0.04]" style={{ bottom: '-2%', right: '-2%', transform: 'rotate(12deg)' }} />
          <BatteryCharging size={90} className="absolute text-slate-400 opacity-[0.03]" style={{ top: '38%', left: '2%', transform: 'rotate(-20deg)' }} />
          <Battery size={100} className="absolute text-blue-400 opacity-[0.03]" style={{ top: '68%', right: '4%', transform: 'rotate(-10deg)' }} />
          <Battery size={60} className="absolute text-slate-400 opacity-[0.03]" style={{ top: '10%', left: '22%', transform: 'rotate(15deg)' }} />
          <Activity size={130} className="absolute text-blue-500 opacity-[0.03]" style={{ bottom: '10%', left: '-1%', transform: 'rotate(0deg)' }} />
          <Activity size={70} className="absolute text-slate-400 opacity-[0.03]" style={{ top: '28%', right: '2%', transform: 'rotate(-12deg)' }} />
          <Cpu size={120} className="absolute text-slate-400 opacity-[0.03]" style={{ top: '4%', right: '14%', transform: 'rotate(10deg)' }} />
          <Cpu size={65} className="absolute text-blue-400 opacity-[0.03]" style={{ bottom: '36%', right: '12%', transform: 'rotate(-25deg)' }} />
          <Wifi size={90} className="absolute text-blue-300 opacity-[0.04]" style={{ bottom: '4%', left: '28%', transform: 'rotate(0deg)' }} />
          <Wifi size={55} className="absolute text-slate-400 opacity-[0.03]" style={{ top: '46%', left: '16%', transform: 'rotate(8deg)' }} />
        </div>
        <Toaster />

        <header className="h-14 bg-white border-b border-slate-200 flex items-center justify-between px-8 shrink-0 no-print">
          <div className="flex items-center space-x-3 text-slate-400 text-sm font-medium">
            <NavigationControls
              history={history}
              historyIndex={historyIndex}
              onBack={goBack}
              onForward={goForward}
              onClear={clearHistory}
            />
            <span className="text-slate-600">Starline</span>
            <span>/</span>
            <span className="text-slate-900 font-bold">{getTabLabel(activeTab)}</span>
          </div>

          <div className="flex items-center space-x-2">

            {isAdmin && (
              <>
                <div ref={storageNoticeRef} className="relative mr-2">
                  <div className="flex items-center bg-slate-50 border border-slate-200 rounded-full p-1 h-9">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ${localStorage.getItem('dbConfig') && JSON.parse(localStorage.getItem('dbConfig') || '{}').type === 'EXTERNAL'
                      ? 'bg-purple-100 text-purple-700'
                      : 'bg-blue-100 text-blue-700'
                      }`}>
                      {localStorage.getItem('dbConfig') && JSON.parse(localStorage.getItem('dbConfig') || '{}').type === 'EXTERNAL' ? 'SSD' : 'Internal'}
                    </span>
                    <button
                      title="Manage Database"
                      onClick={() => navigate('database-management')}
                      className={`ml-1 p-1.5 rounded-full transition-all ${activeTab === 'database-management'
                        ? 'bg-slate-900 text-white shadow-md'
                        : 'text-slate-400 hover:text-slate-900 hover:bg-slate-200'
                        }`}
                    >
                      <DatabaseIcon size={16} />
                    </button>
                  </div>

                  {showDbNotification && dbNotificationData && (
                    <div className="absolute right-0 top-[calc(100%+16px)] z-50 w-80 animate-in slide-in-from-top-4 fade-in duration-500">
                      <style>{`
                        @keyframes shrinkX {
                          from { transform: scaleX(1); }
                          to { transform: scaleX(0); }
                        }
                      `}</style>
                      <div className={`relative overflow-hidden rounded-2xl border p-5 shadow-2xl backdrop-blur-xl ${dbNotificationData.isSSD ? 'border-purple-200/60 bg-white/95 shadow-purple-900/10' : 'border-blue-200/60 bg-white/95 shadow-blue-900/10'}`}>
                        <div className="flex items-start gap-4">
                          <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ${dbNotificationData.isSSD ? 'from-purple-500 to-fuchsia-600 shadow-lg shadow-purple-500/30' : 'from-blue-500 to-cyan-600 shadow-lg shadow-blue-500/30'} text-white`}>
                            <DatabaseIcon size={20} className="drop-shadow-sm" />
                          </div>
                          <div className="min-w-0 flex-1 pt-0.5">
                            <h4 className="text-base font-black text-slate-900 tracking-tight">System Storage</h4>
                            <p className={`mt-1 text-[13px] font-bold ${dbNotificationData.isSSD ? 'text-purple-600' : 'text-blue-600'}`}>
                              {dbNotificationData.isSSD ? 'SSD Active' : 'Internal Active'}
                            </p>
                            <p className="mt-1.5 truncate text-[11px] font-bold text-slate-500 bg-slate-100 rounded-md py-1 px-2 border border-slate-200">
                              {dbNotificationData.path}
                            </p>
                          </div>
                          <button
                            onClick={() => setShowDbNotification(false)}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-700"
                            aria-label="Close storage notification"
                          >
                            <span className="block text-sm font-bold leading-none mt-[-2px]">x</span>
                          </button>
                        </div>
                        <div className="absolute bottom-0 left-0 h-[3px] bg-slate-100 w-full overflow-hidden">
                          <div className={`h-full w-full origin-left bg-gradient-to-r ${dbNotificationData.isSSD ? 'from-purple-500 to-fuchsia-500' : 'from-blue-500 to-cyan-500'}`} style={{ animation: 'shrinkX 3s linear forwards' }} />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="w-px h-6 bg-slate-200 mx-1" />

                <button
                  onClick={() => navigate('backup')}
                  className={`p-2 rounded-full transition-all flex items-center justify-center ${activeTab === 'backup'
                    ? 'bg-slate-900 text-white shadow-md'
                    : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  title="Backup to SSD"
                >
                  <Download size={18} />
                </button>

                <div className="w-px h-6 bg-slate-200 mx-1" />
              </>
            )}
            {/* Notification bell */}
            {isAdmin && <NotificationBell onNavigate={navigate} />}

            {/* Logged-in user badge */}
            {user && (
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-full pl-1 pr-3 h-9">
                <div className="w-7 h-7 rounded-full bg-slate-900 flex items-center justify-center shrink-0">
                  <span className="text-[10px] font-black text-white uppercase">
                    {user.username?.slice(0, 2)}
                  </span>
                </div>
                <span className="text-[11px] font-bold text-slate-800 capitalize">{user.username}</span>
              </div>
            )}
            <div className="w-px h-6 bg-slate-200 mx-1" />
            <button 
              onClick={handleLogoutClick}
              className="flex flex-col items-center justify-center group relative p-1.5 -m-1.5 rounded-xl transition-all hover:bg-rose-50 active:bg-rose-100 cursor-pointer"
              title="Click to Logout"
            >
              <div className="flex items-center justify-center text-rose-600 transition-transform group-active:scale-95">
                <Lock size={20} strokeWidth={2} />
              </div>
              <span className={`text-[9px] font-bold tabular-nums transition-colors select-none ${sessionRemainingSeconds <= 300 ? 'text-rose-500 animate-pulse' : 'text-slate-400 group-hover:text-rose-600'}`}>
                {String(Math.floor(sessionRemainingSeconds / 60)).padStart(2, '0')}:{String(sessionRemainingSeconds % 60).padStart(2, '0')}
              </span>
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto custom-scrollbar">
          {/* Session expiry countdown banner */}
          {sessionCountdown !== null && (
            <div className="sticky top-0 z-50 flex items-center justify-between gap-3 bg-rose-50 border-b border-rose-200 px-8 py-2 animate-in slide-in-from-top-2 duration-300">
              <div className="flex items-center gap-2 text-rose-700">
                <Clock size={14} className="shrink-0 animate-pulse" />
                <span className="text-xs font-bold uppercase tracking-wider">
                  Session expiring in{' '}
                  <span className="font-black tabular-nums">
                    {String(Math.floor(sessionCountdown / 60)).padStart(2, '0')}:{String(sessionCountdown % 60).padStart(2, '0')}
                  </span>
                  {' '}— you will be logged out automatically
                </span>
              </div>
              <button
                onClick={() => setShowKeepAliveAuth(true)}
                className="px-3 py-1 bg-rose-600 text-white rounded-lg text-[10px] font-black uppercase tracking-widest hover:bg-rose-700 transition-colors active:scale-95 shrink-0"
              >
                Keep Session Alive
              </button>
            </div>
          )}
          {isAdmin && <BackupReminderBanner activeTab={activeTab} onOpenBackup={() => navigate('backup')} />}
          <div className={`${(activeTab === 'controls' || activeTab === 'manufacturing') ? 'p-0' : 'p-8'} max-w-[1600px] mx-auto h-full`}>
            {renderContent()}
          </div>
        </main>
      </div >

      {updateState && showUpdateNotice && UPDATE_READY_STATUSES.includes(updateState.status) && (
        <div className="fixed bottom-6 right-6 z-[120] w-[390px] max-w-[calc(100vw-1.5rem)] no-print">
          <div
            className={`relative overflow-hidden rounded-[28px] border border-slate-200/80 bg-white/96 backdrop-blur-md shadow-[0_28px_70px_-34px_rgba(15,23,42,0.5)] ${getUpdateAccent(updateState.status).glow}`}
            style={{ boxShadow: '0 10px 30px -12px rgba(15,23,42,0.18), 0 26px 60px -28px rgba(15,23,42,0.24)' }}
          >
            <div className={`h-24 w-full bg-gradient-to-r ${getUpdateAccent(updateState.status).banner}`} />
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <Zap size={120} className="absolute -top-6 -left-5 text-white/10" />
              <BatteryCharging size={88} className="absolute top-3 right-6 text-white/10" />
              <Activity size={60} className="absolute bottom-24 right-10 text-slate-300/30" />
            </div>

            <div className="relative px-5 pb-5">
              <div className="flex items-start justify-between gap-4 -mt-10">
                <div className={`flex h-16 w-16 items-center justify-center rounded-[20px] border shadow-sm ${getUpdateAccent(updateState.status).iconWrap}`}>
                  {updateState.status === 'downloaded' ? <CheckCircle2 size={28} /> : updateState.status === 'error' ? <RefreshCw size={26} /> : <Download size={26} />}
                </div>
                <button
                  onClick={() => setShowUpdateNotice(false)}
                  className="mt-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/80 text-slate-400 transition-colors hover:text-slate-700"
                  aria-label="Dismiss update notice"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="mt-4">
                <div className={`inline-flex items-center rounded-full px-3 py-1 text-[11px] font-semibold ${getUpdateAccent(updateState.status).pill}`}>
                  Starline update
                </div>
                <h3 className="mt-3 text-[26px] leading-[1.05] font-black tracking-tight text-slate-900">
                  {getUpdateHeading(updateState)}
                </h3>
                <p className="mt-3 text-sm font-medium leading-6 text-slate-600">
                  {getUpdateSubtext(updateState)}
                </p>
              </div>

              {updateState.status === 'downloading' && (
                <div className="mt-5 rounded-2xl bg-slate-50 p-4">
                  <div className="h-2.5 overflow-hidden rounded-full bg-white shadow-inner">
                    <div
                      className={`h-full rounded-full bg-gradient-to-r ${getUpdateAccent(updateState.status).progress} transition-all`}
                      style={{ width: `${Math.max(4, Math.min(100, updateState.progress || 0))}%` }}
                    />
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs font-semibold text-slate-500">
                    <span>Download progress</span>
                    <span>{Math.round(updateState.progress || 0)}%</span>
                  </div>
                </div>
              )}

              <div className="mt-5 flex gap-3">
                {updateState.status === 'available' && (
                  <>
                    <button
                      onClick={handleDownloadUpdate}
                      className="flex-1 rounded-2xl px-4 py-3 text-sm font-bold text-white transition-all active:scale-[0.98]"
                      style={{ background: getUpdateAccent(updateState.status).button, boxShadow: '0 8px 22px rgba(15,23,42,0.18)' }}
                    >
                      Download update
                    </button>
                    <button
                      onClick={handleCheckUpdates}
                      className="rounded-2xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-50"
                    >
                      Check again
                    </button>
                  </>
                )}

                {updateState.status === 'downloaded' && (
                  <>
                    <button
                      onClick={handleInstallUpdate}
                      className="flex-1 rounded-2xl px-4 py-3 text-sm font-bold text-white transition-all active:scale-[0.98]"
                      style={{ background: getUpdateAccent(updateState.status).button, boxShadow: '0 8px 22px rgba(5,150,105,0.18)' }}
                    >
                      Restart and install
                    </button>
                    <button
                      onClick={() => setShowUpdateNotice(false)}
                      className="rounded-2xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-50"
                    >
                      Later
                    </button>
                  </>
                )}

                {updateState.status === 'error' && (
                  <>
                    <button
                      onClick={handleCheckUpdates}
                      className="flex-1 rounded-2xl px-4 py-3 text-sm font-bold text-white transition-all active:scale-[0.98]"
                      style={{ background: getUpdateAccent(updateState.status).button, boxShadow: '0 8px 22px rgba(190,24,93,0.16)' }}
                    >
                      Try again
                    </button>
                    <button
                      onClick={() => setShowUpdateNotice(false)}
                      className="rounded-2xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-50"
                    >
                      Close
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <Dialog open={showUpdateCelebration} onOpenChange={(open) => { if (!open) dismissCelebration(); }}>
        <DialogContent className="sm:max-w-md p-0 border-0 bg-transparent shadow-none">
          <div className="relative overflow-hidden rounded-[30px] bg-white" style={{ boxShadow: '0 12px 32px -10px rgba(15,23,42,0.2), 0 28px 80px -26px rgba(15,23,42,0.26)' }}>
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background: 'radial-gradient(ellipse at 20% 20%, rgba(96,165,250,0.12) 0%, rgba(255,255,255,0) 45%), radial-gradient(ellipse at 80% 0%, rgba(16,185,129,0.12) 0%, rgba(255,255,255,0) 40%), radial-gradient(ellipse at 50% 100%, rgba(251,191,36,0.12) 0%, rgba(255,255,255,0) 45%)',
              }}
            />
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
              {[...Array(12)].map((_, index) => (
                <span
                  key={index}
                  className="absolute block rounded-full animate-bounce"
                  style={{
                    width: `${8 + (index % 3) * 4}px`,
                    height: `${8 + (index % 3) * 4}px`,
                    left: `${8 + index * 7}%`,
                    top: `${10 + (index % 4) * 14}%`,
                    background: ['#0f172a', '#2563eb', '#10b981', '#f59e0b'][index % 4],
                    opacity: 0.18,
                    animationDuration: `${1.6 + (index % 4) * 0.2}s`,
                  }}
                />
              ))}
            </div>

            <div className="relative p-8 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[22px] shadow-lg" style={{ background: 'linear-gradient(135deg, #0f172a 0%, #1e40af 100%)' }}>
                <Sparkles size={28} className="text-blue-300" />
              </div>
              <DialogTitle className="mt-5 text-[30px] leading-none font-black tracking-tight text-slate-900">
                You are on the latest version
              </DialogTitle>
              <p className="mt-3 text-sm font-medium leading-6 text-slate-600">
                {celebrationVersion
                  ? `Starline Enterprise ${celebrationVersion} is installed and ready to go.`
                  : 'Starline Enterprise is updated and ready to go.'}
              </p>
              <div className="mt-6 rounded-2xl bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700">
                Update completed successfully.
              </div>
              <button
                type="button"
                onClick={dismissCelebration}
                className="mt-6 w-full rounded-2xl py-3 text-sm font-bold text-white transition-all active:scale-[0.98]"
                style={{ background: 'linear-gradient(135deg, #0f172a 0%, #1e40af 100%)', boxShadow: '0 8px 22px rgba(15,23,42,0.18)' }}
              >
                Okay
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {showHelp && <ShortcutsModal onClose={() => setShowHelp(false)} />}

      <Dialog 
        open={showKeepAliveAuth || isSessionExpiredLock} 
        onOpenChange={(open) => {
          if (!open && isSessionExpiredLock) return;
          setShowKeepAliveAuth(open);
          if (!open) {
            setKeepAlivePassword('');
            setKeepAliveError('');
          }
        }}
      >
        <DialogContent 
           className={`sm:max-w-md p-6 border-0 bg-white rounded-2xl shadow-xl data-[state=open]:slide-in-from-top-[50%] data-[state=closed]:slide-out-to-top-[50%] ${isSessionExpiredLock ? '[&>button]:hidden' : ''}`}
           onPointerDownOutside={(event) => {
             if (isSessionExpiredLock) event.preventDefault();
           }}
           onEscapeKeyDown={(event) => {
             if (isSessionExpiredLock) event.preventDefault();
           }}
        >
          {isSessionExpiredLock && (
            <div className="absolute -top-4 -right-4 bg-rose-500 text-white rounded-full p-3 shadow-lg flex items-center gap-2 pr-5 animate-in zoom-in-50">
               <Lock size={16} /><span className="text-[10px] font-black uppercase tracking-widest whitespace-nowrap">Session Locked</span>
            </div>
          )}
          <div className="flex flex-col items-center text-center space-y-4">
            <div className={`w-16 h-16 flex items-center justify-center mb-2 shadow-sm rounded-full ${isSessionExpiredLock ? 'bg-rose-50 border border-rose-100 text-rose-600' : 'bg-blue-50 border border-blue-100 text-blue-600'}`}>
              <KeyRound size={32} />
            </div>
            <DialogTitle className="text-xl font-bold text-slate-900 tracking-tight">{isSessionExpiredLock ? 'Session Expired' : 'Verify Access'}</DialogTitle>
            <p className="text-sm text-slate-500 max-w-[280px]">
              Please enter your password for <b className="text-slate-700">{user?.username}</b> to {isSessionExpiredLock ? 'resume' : 'extend'} your session.
            </p>

            <form onSubmit={handleKeepAliveAttempt} className="w-full mt-4 space-y-4">
              <div className="relative group text-left">
                <KeyRound className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-blue-500 transition-colors" size={18} />
                <input
                  type="password"
                  autoFocus
                  placeholder="Your Password"
                  required
                  className={`w-full pl-12 pr-4 py-3.5 bg-white border rounded-xl text-sm font-bold outline-none transition-all placeholder:text-slate-300
                            ${keepAliveError
                      ? 'border-rose-300 bg-rose-50 text-rose-600 focus:border-rose-500 shadow-sm shadow-rose-100'
                      : 'border-slate-200 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/5'
                    }`}
                  value={keepAlivePassword}
                  onChange={e => { setKeepAlivePassword(e.target.value); setKeepAliveError(''); }}
                />
              </div>

              <div className="flex gap-3 w-full pt-2">
                {isSessionExpiredLock ? (
                  <button
                    type="button"
                    onClick={handleLogoutClick}
                    className="flex-1 py-3 px-4 rounded-xl font-bold text-sm bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors tracking-wide"
                  >
                    Log out
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => { setShowKeepAliveAuth(false); setKeepAlivePassword(''); setKeepAliveError(''); }}
                    className="flex-1 py-3 px-4 rounded-xl font-bold text-sm bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors tracking-wide"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isKeepAliveLoading || !keepAlivePassword}
                  className="flex-1 py-3 px-4 rounded-xl font-bold text-sm bg-blue-600 text-white hover:bg-blue-700 shadow-md shadow-blue-200 transition-colors tracking-wide disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isKeepAliveLoading ? <Loader2 size={16} className="animate-spin text-white/50" /> : isSessionExpiredLock ? 'Enter password' : 'Verify'}
                </button>
              </div>
            </form>
          </div>
        </DialogContent>
      </Dialog>

    </div >
  );
};

export default App;
