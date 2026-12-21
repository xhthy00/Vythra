import {
  ArrowPathIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
} from '@heroicons/react/24/outline';
import { useCallback, useEffect, useState } from 'react';

import type {
  ComputerUseState,
  ComputerUseStateResponse,
  CuaApplicationGrantView,
  CuaSystemPermission,
} from '../../../shared/computerUse/native';
import { isComputerUseSystemReady } from '../../../shared/computerUse/native';
import { i18nService } from '../../services/i18n';
import {
  SETTINGS_ACTION_BUTTON_CLASS,
  SettingsCard,
  SettingsCardMessage,
  SettingsItem,
  SettingsSection,
  SettingsStatusBadge,
  SettingsStatusTone,
  SettingsSwitch,
} from './SettingsLayout';
import { SETTINGS_DESCRIPTION_TEXT, SETTINGS_ITEM_TITLE_TEXT } from './settingsTypography';

const t = (key: string) => i18nService.t(key);

function errorFrom(result: ComputerUseStateResponse): string {
  return result.error || t('computerUseUpdateFailed');
}

export default function ComputerUseSettings() {
  const [state, setState] = useState<ComputerUseState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) {
      setLoading(true);
      setError(null);
    }
    try {
      const result = await window.electron.dshHost.getComputerUseState();
      if (!result.ok || !result.state) {
        setError(result.error || t('computerUseLoadFailed'));
        return;
      }
      setState(result.state);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : t('computerUseLoadFailed'));
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const refreshOnFocus = () => { void load(true); };
    window.addEventListener('focus', refreshOnFocus);
    return () => window.removeEventListener('focus', refreshOnFocus);
  }, [load]);

  // Enabling ui-cua starts the native provider asynchronously. Poll briefly
  // until its cuaAccess service appears, without blocking the settings RPC.
  useEffect(() => {
    if (!state?.enabled || state.applied) return undefined;
    const timer = window.setInterval(() => {
      void load(true);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [load, state?.enabled, state?.applied]);

  const macAccessibility = state?.access?.systemStatus?.accessibility === true;
  const macScreenRecording = state?.access?.systemStatus?.screenRecording === true;
  useEffect(() => {
    if (!state?.enabled || !state.applied || state.platform !== 'darwin') return undefined;
    if (macAccessibility && macScreenRecording) return undefined;
    const timer = window.setInterval(() => { void load(true); }, 1500);
    return () => window.clearInterval(timer);
  }, [load, macAccessibility, macScreenRecording, state?.applied, state?.enabled, state?.platform]);

  const update = useCallback(async (
    key: string,
    operation: () => Promise<ComputerUseStateResponse>,
  ) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    try {
      const result = await operation();
      if (!result.ok || !result.state) {
        setError(errorFrom(result));
        return;
      }
      setState(result.state);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : t('computerUseUpdateFailed'));
    } finally {
      setBusy(null);
    }
  }, [busy]);

  const handleToggleEnabled = () => {
    if (!state || busy) return;
    void update('enabled', () => window.electron.dshHost.setComputerUseEnabled(!state.enabled));
  };

  const handleToggleSystemInput = () => {
    const configuration = state?.access?.systemInput;
    if (!configuration || !configuration.writable || configuration.blocked === null || busy) return;
    void update(
      'system-input',
      () => window.electron.dshHost.setComputerUseSystemInputBlocked(configuration.blocked === false),
    );
  };

  const handleToggleAnimations = () => {
    if (!state || !state.animationsAvailable || busy) return;
    void update(
      'animations',
      () => window.electron.dshHost.setComputerUseBlockAnimations(!state.blockAnimations),
    );
  };

  const handleRevoke = (app: CuaApplicationGrantView) => {
    if (busy) return;
    void update(`revoke:${app.id}`, () => window.electron.dshHost.revokeComputerUseApplication(app.id));
  };

  const handleRetry = (app: CuaApplicationGrantView) => {
    if (busy) return;
    void update(`retry:${app.id}`, () => window.electron.dshHost.retryComputerUseApplication(app.id));
  };

  const handleMacPermission = (permission: CuaSystemPermission, granted: boolean) => {
    if (busy) return;
    const locale = i18nService.getLanguage();
    void update(`permission:${permission}`, () => (
      granted
        ? window.electron.dshHost.openComputerUsePermissionSettings(permission, locale)
        : window.electron.dshHost.requestComputerUsePermission(permission, locale)
    ));
  };

  const access = state?.access;
  const systemStatus = access?.systemStatus;
  const applications = access?.applications;
  const systemInput = access?.systemInput;
  const systemWarnings: string[] = [];
  if (systemStatus?.platform === 'windows') {
    if (systemStatus.sessionLocked === true) systemWarnings.push(t('computerUseLocked'));
    if (systemStatus.captureAvailable === false) systemWarnings.push(t('computerUseCaptureUnavailable'));
    if (systemStatus.elevated === true) systemWarnings.push(t('computerUseElevated'));
  }
  const systemReady = isComputerUseSystemReady(systemStatus);
  const isMac = state?.platform === 'darwin';
  const macHelperName = systemStatus?.launchApplication?.name
    || systemStatus?.helper?.name
    || 'DSH Computer Use.app';
  const canEnable = Boolean(state?.supported) && !loading && !busy;
  const hasWarnings = systemWarnings.length > 0;

  return (
    <div className="space-y-7 pb-2">
      <div className="flex items-start justify-between gap-4">
        <p className={`${SETTINGS_DESCRIPTION_TEXT} text-secondary`}>{t('computerUseDescription')}</p>
        <button
          type="button"
          className={SETTINGS_ACTION_BUTTON_CLASS}
          disabled={loading || busy !== null}
          onClick={() => void load()}
        >
          <ArrowPathIcon className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          {t('computerUseRefresh')}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs leading-5 text-red-700 dark:border-red-900/70 dark:bg-red-950/30 dark:text-red-300"
        >
          <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {loading && !state ? (
        <div className={SETTINGS_DESCRIPTION_TEXT}>{t('computerUseLoading')}</div>
      ) : (
        <>
          <SettingsSection
            title={t('computerUseEnableTitle')}
            description={t('computerUseEnableDescription')}
            action={state && !state.supported ? (
              <SettingsStatusBadge tone={SettingsStatusTone.Warning} label={t('computerUseUnavailable')} />
            ) : undefined}
          >
            <SettingsCard>
              <SettingsItem
                title={t('computerUseEnableTitle')}
                description={state?.supported
                  ? (state.enabled && !state.applied ? t('computerUsePending') : t('computerUseEnableDescription'))
                  : t('computerUseUnsupported')}
                control={(
                  <SettingsSwitch
                    checked={Boolean(state?.enabled)}
                    label={t('computerUseEnableTitle')}
                    disabled={!canEnable || !state?.supported}
                    onClick={handleToggleEnabled}
                  />
                )}
              />
              {state?.enabled && (
                <SettingsItem
                  title={t('computerUseSystemInputTitle')}
                  description={!systemInput || !systemInput.writable
                    ? t('computerUseSystemInputReadOnly')
                    : t('computerUseSystemInputDescription')}
                  control={(
                    <SettingsSwitch
                      checked={systemInput?.blocked === false}
                      label={t('computerUseSystemInputTitle')}
                      disabled={!systemInput || !systemInput.writable || systemInput.blocked === null || busy !== null}
                      onClick={handleToggleSystemInput}
                    />
                  )}
                />
              )}
              {state?.enabled && (
                <SettingsItem
                  title={t('computerUseAnimationsTitle')}
                  description={state.animationsAvailable
                    ? t('computerUseAnimationsDescription')
                    : t('computerUseAnimationsUnavailable')}
                  control={(
                    <SettingsSwitch
                      checked={state.animationsAvailable && !state.blockAnimations}
                      label={t('computerUseAnimationsTitle')}
                      disabled={!state.animationsAvailable || busy !== null}
                      onClick={handleToggleAnimations}
                    />
                  )}
                />
              )}
            </SettingsCard>
          </SettingsSection>

          {state?.enabled && !state.applied && (
            <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-raised px-4 py-3 text-xs text-secondary">
              <ArrowPathIcon className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
              {t('computerUsePending')}
            </div>
          )}

          {state?.enabled && state.applied && access && (
            <>
              {isMac ? (
                <SettingsSection
                  title={t('computerUseMacPermissionsTitle')}
                  description={t('computerUseMacPermissionsDescription').replace('{app}', macHelperName)}
                >
                  <SettingsCard>
                    {([
                      ['accessibility', macAccessibility, 'computerUseMacAccessibility', 'computerUseMacAccessibilityDescription'],
                      ['screenRecording', macScreenRecording, 'computerUseMacScreenRecording', 'computerUseMacScreenRecordingDescription'],
                    ] as const).map(([permission, granted, titleKey, descriptionKey]) => (
                      <SettingsItem
                        key={permission}
                        title={t(titleKey)}
                        description={t(descriptionKey)}
                        control={(
                          <div className="flex items-center gap-2">
                            <SettingsStatusBadge
                              tone={granted ? SettingsStatusTone.Success : SettingsStatusTone.Warning}
                              label={t(granted ? 'computerUseMacGranted' : 'computerUseMacNotGranted')}
                            />
                            <button
                              type="button"
                              className={SETTINGS_ACTION_BUTTON_CLASS}
                              disabled={busy !== null}
                              onClick={() => handleMacPermission(permission, granted)}
                            >
                              {t(granted ? 'computerUseMacOpenSettings' : 'computerUseMacRequest')}
                            </button>
                          </div>
                        )}
                      />
                    ))}
                    <SettingsCardMessage>{t('computerUseMacRefreshHint')}</SettingsCardMessage>
                    {access.errors.length > 0 && (
                      <SettingsCardMessage>
                        <span className="break-words">{access.errors.join('；')}</span>
                      </SettingsCardMessage>
                    )}
                  </SettingsCard>
                </SettingsSection>
              ) : (
                <SettingsSection title={t('computerUseStatusTitle')}>
                  <SettingsCard>
                    {systemReady ? (
                      <SettingsItem
                        title={t('computerUseReady')}
                        description={systemStatus?.platform === 'windows' && systemStatus.helper?.name
                          ? systemStatus.helper.name
                          : undefined}
                        control={<CheckCircleIcon className="h-5 w-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />}
                      />
                    ) : hasWarnings ? (
                      systemWarnings.map(warning => (
                        <SettingsItem
                          key={warning}
                          title={warning}
                          control={<ExclamationTriangleIcon className="h-5 w-5 text-amber-600 dark:text-amber-400" aria-hidden="true" />}
                        />
                      ))
                    ) : (
                      <SettingsItem
                        title={t('computerUseStatusUnknown')}
                        control={<ExclamationTriangleIcon className="h-5 w-5 text-amber-600 dark:text-amber-400" aria-hidden="true" />}
                      />
                    )}
                    {access.errors.length > 0 && (
                      <SettingsCardMessage>
                        <span className="break-words">{access.errors.join('；')}</span>
                      </SettingsCardMessage>
                    )}
                  </SettingsCard>
                </SettingsSection>
              )}

              <SettingsSection
                title={t('computerUseSavedAppsTitle')}
                description={t('computerUseSavedAppsDescription')}
              >
                <SettingsCard>
                  {!applications || (applications.allowedApps.length === 0 && applications.blockedApps.length === 0) ? (
                    <SettingsCardMessage>{t('computerUseNoSavedApps')}</SettingsCardMessage>
                  ) : (
                    <>
                      {applications.allowedApps.length > 0 && (
                        <div>
                          <div className="px-4 pt-3 text-xs font-medium text-secondary">
                            {t('computerUseAllowedApps')}
                          </div>
                          {applications.allowedApps.map(app => (
                            <div key={app.id} className="flex items-center gap-3 px-4 py-3">
                              {app.icon && (
                                <img src={app.icon} alt="" aria-hidden="true" className="h-6 w-6 shrink-0 rounded-md object-contain" />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className={`${SETTINGS_ITEM_TITLE_TEXT} truncate font-medium text-foreground`}>{app.name}</div>
                                {app.executablePath && (
                                  <div className={`${SETTINGS_DESCRIPTION_TEXT} truncate text-secondary`} title={app.executablePath}>
                                    {app.executablePath}
                                  </div>
                                )}
                              </div>
                              <button
                                type="button"
                                className={SETTINGS_ACTION_BUTTON_CLASS}
                                disabled={busy !== null}
                                onClick={() => handleRevoke(app)}
                              >
                                {t('computerUseRevoke')}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      {applications.blockedApps.length > 0 && (
                        <div className={applications.allowedApps.length > 0 ? 'border-t border-border' : ''}>
                          <div className="px-4 pt-3 text-xs font-medium text-secondary">
                            {t('computerUseBlockedApps')}
                          </div>
                          {applications.blockedApps.map(app => (
                            <div key={app.id} className="flex items-center gap-3 px-4 py-3">
                              {app.icon && (
                                <img src={app.icon} alt="" aria-hidden="true" className="h-6 w-6 shrink-0 rounded-md object-contain" />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className={`${SETTINGS_ITEM_TITLE_TEXT} truncate font-medium text-foreground`}>{app.name}</div>
                                {app.executablePath && (
                                  <div className={`${SETTINGS_DESCRIPTION_TEXT} truncate text-secondary`} title={app.executablePath}>
                                    {app.executablePath}
                                  </div>
                                )}
                              </div>
                              <button
                                type="button"
                                className={SETTINGS_ACTION_BUTTON_CLASS}
                                disabled={busy !== null}
                                onClick={() => handleRetry(app)}
                              >
                                {t('computerUseRetry')}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      {applications.persistentAvailable === false && (
                        <SettingsCardMessage>{t('computerUseNotPersistent')}</SettingsCardMessage>
                      )}
                    </>
                  )}
                </SettingsCard>
              </SettingsSection>
            </>
          )}
        </>
      )}
    </div>
  );
}
