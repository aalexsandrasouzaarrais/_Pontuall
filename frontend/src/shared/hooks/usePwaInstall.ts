import { useCallback, useSyncExternalStore } from 'react';
import {
  dismissInstallBanner,
  getPwaInstallSnapshot,
  isInstallBannerDismissed,
  shouldShowInstallBanner,
  subscribePwaInstallState,
  triggerPwaInstallPrompt,
  type PwaInstallSnapshot,
} from '@/lib/pwa';

const SERVER_SNAPSHOT: PwaInstallSnapshot = {
  canPromptInstall: false,
  isIos: false,
  isIosNonSafari: false,
  isInstalled: false,
  isInstalling: false,
  isDismissed: false,
  forceShowGuide: false,
  isMobile: false,
};

export function usePwaInstall() {
  const snapshot = useSyncExternalStore(
    subscribePwaInstallState,
    getPwaInstallSnapshot,
    () => SERVER_SNAPSHOT
  );

  const dismissed = snapshot.isDismissed || isInstallBannerDismissed();
  const shouldShowBanner = shouldShowInstallBanner({
    isMobile: snapshot.isMobile,
    isInstalled: snapshot.isInstalled,
    isDismissed: dismissed,
    canPromptInstall: snapshot.canPromptInstall,
    isIos: snapshot.isIos,
    forceShowGuide: snapshot.forceShowGuide,
  });

  const install = useCallback(async () => {
    return triggerPwaInstallPrompt();
  }, []);

  const dismiss = useCallback(() => {
    dismissInstallBanner();
  }, []);

  return {
    shouldShowBanner,
    canPromptInstall: snapshot.canPromptInstall,
    isIos: snapshot.isIos,
    isIosNonSafari: snapshot.isIosNonSafari,
    isInstalled: snapshot.isInstalled,
    isInstalling: snapshot.isInstalling,
    forceShowGuide: snapshot.forceShowGuide,
    isMobile: snapshot.isMobile,
    install,
    dismiss,
  };
}
