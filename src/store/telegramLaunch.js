export function normalizeTelegramLaunch(rawInitData, launchParams) {
  return {
    initData: typeof rawInitData === 'string' ? rawInitData : '',
    startParam: String(launchParams?.tgWebAppStartParam || launchParams?.tgWebAppData?.startParam || ''),
    telegram: Boolean(launchParams?.tgWebAppPlatform && launchParams.tgWebAppPlatform !== 'unknown'),
  };
}
