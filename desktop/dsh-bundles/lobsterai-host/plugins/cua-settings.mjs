/**
 * Host-side control plane for the DSH-native Computer Use provider.
 *
 * DSH owns ui-cua, cuaAccess, its permission store and the native helper.
 * This module only bridges those services to Vythra's owner-only ops route.
 */

const CUA_ROW_ID = 'ui-cua';
const APPLICATION_ID = /^[a-f0-9]{64}$/;
const SYSTEM_PERMISSIONS = new Set(['accessibility', 'screenRecording']);

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

async function capture(errors, label, operation) {
  try {
    return await operation();
  } catch (error) {
    errors.push(`${label}: ${errorMessage(error)}`);
    return null;
  }
}

function getCuaAccess(ctx) {
  return ctx.get('cuaAccess') ?? null;
}

function readCuaSettings(ctx) {
  const editor = ctx.get('configEditor');
  if (!editor) return { supported: false, config: null };
  let row;
  try {
    row = editor.configuration().find(({ entry }) => entry.options.id === CUA_ROW_ID);
  } catch {
    return { supported: false, config: null };
  }
  if (!row) return { supported: false, config: null };
  const config = {
    ...(row.inherited ?? {}),
    ...(row.override ?? {}),
  };
  return {
    supported: process.platform === 'win32' || process.platform === 'darwin',
    config: {
      enabled: config.enabled === true,
      blockSystemInput: config.blockSystemInput !== false,
      blockPreview: config.blockPreview === true,
      blockAnimations: config.blockAnimations === true,
    },
  };
}

function decorateApplications(applications, icons) {
  const attach = (app) => {
    const icon = (app.iconPath && icons?.[app.iconPath])
      || (app.executablePath && icons?.[app.executablePath])
      || null;
    return {
      id: String(app.id),
      name: String(app.name),
      ...(typeof app.executablePath === 'string' ? { executablePath: app.executablePath } : {}),
      ...(typeof app.iconPath === 'string' ? { iconPath: app.iconPath } : {}),
      ...(icon ? { icon } : {}),
    };
  };
  return {
    allowedApps: (applications.allowedApps ?? []).map(attach),
    blockedApps: (applications.blockedApps ?? []).map(attach),
    persistentAvailable: applications.persistentAvailable === true,
  };
}

async function readCuaAccess(ctx) {
  const access = getCuaAccess(ctx);
  if (!access) return null;
  const errors = [];
  const systemInput = await capture(errors, 'systemInput', () => access.systemInputConfiguration());
  const systemStatus = await capture(errors, 'systemStatus', () => access.systemStatus());
  const rawApplications = await capture(errors, 'applications', () => access.applications());
  let applications = null;
  if (rawApplications) {
    const hasAny = (rawApplications.allowedApps?.length ?? 0) + (rawApplications.blockedApps?.length ?? 0) > 0;
    const icons = hasAny
      ? await capture(errors, 'applicationIcons', () => access.applicationIcons())
      : {};
    applications = decorateApplications(rawApplications, icons);
  }
  return { systemInput, systemStatus, applications, errors };
}

/** Read effective profile settings plus live DSH permission observations. */
export async function getComputerUseState(ctx) {
  const { supported, config } = readCuaSettings(ctx);
  const applied = Boolean(getCuaAccess(ctx));
  const animationsAvailable = applied && Boolean(ctx.get('cuaAnimationPreference')?.available?.());
  return {
    platform: process.platform,
    supported,
    enabled: config?.enabled === true,
    applied,
    blockAnimations: config?.blockAnimations === true,
    animationsAvailable,
    access: applied ? await readCuaAccess(ctx) : null,
  };
}

/** Persist the ui-cua switch through DSH's profile-aware config editor. */
export async function setComputerUseEnabled(ctx, enabled) {
  if (typeof enabled !== 'boolean') throw new Error('enabled must be a boolean');
  const editor = ctx.get('configEditor');
  if (!editor) throw new Error('DSH config editor is unavailable');
  const entry = editor.entries().find((candidate) => candidate.options.id === CUA_ROW_ID);
  if (!entry) throw new Error('DSH ui-cua configuration row is unavailable on this platform');
  await editor.edit(entry, (current) => ({ ...(current ?? {}), enabled }));
  return getComputerUseState(ctx);
}

/** Toggle whether the model may request explicit system mouse/keyboard input. */
export async function setComputerUseSystemInputBlocked(ctx, blocked) {
  if (typeof blocked !== 'boolean') throw new Error('blocked must be a boolean');
  const access = getCuaAccess(ctx);
  if (!access) throw new Error('Computer Use is not active');
  const configuration = access.systemInputConfiguration();
  if (!configuration?.writable) throw new Error('System input policy is managed by the provider configuration');
  await access.setSystemInputBlocked(blocked);
  return getComputerUseState(ctx);
}

/** Keep DSH's static border/pointer mode as the reduced-motion alternative. */
export async function setComputerUseBlockAnimations(ctx, blocked) {
  if (typeof blocked !== 'boolean') throw new Error('blocked must be a boolean');
  const editor = ctx.get('configEditor');
  if (!editor) throw new Error('DSH config editor is unavailable');
  const entry = editor.entries().find((candidate) => candidate.options.id === CUA_ROW_ID);
  if (!entry) throw new Error('DSH ui-cua configuration row is unavailable on this platform');
  await editor.edit(entry, (current) => ({ ...(current ?? {}), blockAnimations: blocked }));
  return getComputerUseState(ctx);
}

function validateApplicationId(id) {
  if (typeof id !== 'string' || !APPLICATION_ID.test(id)) {
    throw new Error('Invalid Computer Use application id');
  }
  return id;
}

/** Withdraw an "always allow" decision; active session grants remain intact. */
export async function revokeComputerUseApplication(ctx, id) {
  const access = getCuaAccess(ctx);
  if (!access) throw new Error('Computer Use is not active');
  await access.revoke(validateApplicationId(id));
  return getComputerUseState(ctx);
}

/** Clear persistent and session denials so the next selection asks again. */
export async function retryComputerUseApplication(ctx, id) {
  const access = getCuaAccess(ctx);
  if (!access) throw new Error('Computer Use is not active');
  await access.retryApproval(validateApplicationId(id));
  return getComputerUseState(ctx);
}

/** Read the first snapshot of DSH's in-memory per-session app activity stream. */
export async function getComputerUseSessionApps(ctx, sessionId) {
  if (typeof sessionId !== 'string' || !sessionId.trim()) throw new Error('sessionId is required');
  const access = getCuaAccess(ctx);
  if (!access || typeof access.sessionApps !== 'function') return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    for await (const apps of access.sessionApps(sessionId.trim(), controller.signal)) {
      return (apps ?? []).map((app) => ({
        appId: String(app.appId),
        appName: String(app.appName),
        lastUsedAt: Number(app.lastUsedAt),
        status: app.status,
      }));
    }
    return [];
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

function validateSystemPermission(permission) {
  if (!SYSTEM_PERMISSIONS.has(permission)) {
    throw new Error('Unknown Computer Use system permission');
  }
  return permission;
}

function permissionLocale(locale) {
  return typeof locale === 'string' && locale.trim() ? locale.trim() : 'en';
}

/** Open the macOS privacy pane and the provider-owned native permission guide. */
export async function requestComputerUsePermission(ctx, permission, locale) {
  if (process.platform !== 'darwin') throw new Error('System permission requests are only available on macOS');
  const access = getCuaAccess(ctx);
  if (!access) throw new Error('Computer Use is not active');
  await access.requestPermission(validateSystemPermission(permission), permissionLocale(locale));
  return getComputerUseState(ctx);
}

/** Open the macOS privacy pane for revoking an existing permission. */
export async function openComputerUsePermissionSettings(ctx, permission, locale) {
  if (process.platform !== 'darwin') throw new Error('System permission settings are only available on macOS');
  const access = getCuaAccess(ctx);
  if (!access) throw new Error('Computer Use is not active');
  await access.openSettings(validateSystemPermission(permission), permissionLocale(locale));
  return getComputerUseState(ctx);
}
