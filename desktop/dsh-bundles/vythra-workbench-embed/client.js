window.__ModuleLoader__.load({
  id: '@vythra/dsh-workbench-embed',
  factory: () => {
    const HASH_FLAG = 'vythra-workbench';
    const STYLE_ID = 'vythra-workbench-embed-style';
    const RETRY_INTERVAL_MS = 100;
    const PANEL_TIMEOUT_MS = 8000;
    const THEMES = ['light', 'dark'];

    const embedCss = `
html[data-vythra-workbench="true"] [data-sidebar-mask],
html[data-vythra-workbench="true"] [data-shell-leading],
html[data-vythra-workbench="true"] [data-side="sidebar"],
html[data-vythra-workbench="true"] [data-side="rightbar"],
html[data-vythra-workbench="true"] [data-rightbar-col],
html[data-vythra-workbench="true"] [data-shell-bottom],
html[data-vythra-workbench="true"] :has(> [data-rightbar-col]) > :has(+ * + [data-rightbar-col]) {
  display: none !important;
}

html[data-vythra-workbench="true"] :has(> [data-rightbar-col]) {
  grid-template-columns: 0px minmax(0, 1fr) 0px !important;
  --dsh-frame-leading-clearance: 0px !important;
  --dsh-frame-top-clearance: 0px !important;
  --dsh-frame-chrome-top: 0px !important;
  padding-top: 0 !important;
}

html[data-vythra-workbench="true"] :has(> [data-rightbar-col]) > :has(+ [data-rightbar-col]) {
  grid-column: 1 / -1 !important;
  border-left: none !important;
}

html[data-vythra-workbench="true"] [data-global-panel] {
  padding-top: 0 !important;
}

html[data-vythra-workbench="true"]:not([data-vythra-workbench-state="ready"])
  :has(> [data-rightbar-col]) > :has(+ [data-rightbar-col]) {
  visibility: hidden !important;
}
`;

    function readTarget() {
      const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const flag = params.get(HASH_FLAG);
      if (flag !== '1' && flag !== 'true') return null;
      return {
        panel: params.get('panel'),
        packageName: params.get('pkg'),
        theme: params.get('theme'),
      };
    }

    function mountEmbedStyle() {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = embedCss;
      (document.head || document.documentElement).appendChild(style);
      return () => style.parentNode?.removeChild(style);
    }

    function apply(ctx) {
      let target = readTarget();
      if (!target) return;

      let syncTheme = () => {};
      ctx.effect(() => {
        const { dataset } = document.documentElement;
        let removeStyle;
        let deadline = null;
        let retry = null;
        let selecting = false;

        function stopWaiting() {
          if (deadline !== null) window.clearTimeout(deadline);
          if (retry !== null) window.clearTimeout(retry);
          deadline = null;
          retry = null;
        }

        function clearEmbed() {
          stopWaiting();
          removeStyle?.();
          removeStyle = undefined;
          delete dataset.vythraWorkbench;
          delete dataset.vythraWorkbenchState;
        }

        function finish(state) {
          stopWaiting();
          dataset.vythraWorkbenchState = state;
        }

        function reconcilePanel() {
          if (!target || selecting) return;
          const { panel, packageName } = target;
          if (!panel || !packageName) {
            finish('missing');
            return;
          }

          try {
            const entry = ctx.slots.entriesOfSlot('main').find(item => item.options.key === panel);
            if (entry && entry.module !== packageName) {
              finish('foreign');
              return;
            }
            if (entry) {
              // selectPanel can notify subscribers synchronously.
              selecting = true;
              if (ctx.layout.panelInfo.getSnapshot().activePanelId !== panel) {
                ctx.layout.selectPanel(panel);
              }
              if (ctx.layout.panelInfo.getSnapshot().activePanelId === panel) {
                finish('ready');
                return;
              }
            }
          } catch {
            // Registration and selection can be temporarily unavailable while DSH composes.
          } finally {
            selecting = false;
          }

          if (deadline === null) {
            finish('missing');
            return;
          }
          dataset.vythraWorkbenchState = 'selecting';
          if (retry === null) {
            retry = window.setTimeout(() => {
              retry = null;
              reconcilePanel();
            }, RETRY_INTERVAL_MS);
          }
        }

        function updateTarget() {
          const next = readTarget();
          const samePanel = next && target && next.panel === target.panel && next.packageName === target.packageName;
          target = next;
          if (!target) {
            clearEmbed();
          } else {
            if (!removeStyle) removeStyle = mountEmbedStyle();
            dataset.vythraWorkbench = 'true';
            if (!samePanel || !dataset.vythraWorkbenchState) {
              stopWaiting();
              deadline = window.setTimeout(() => {
                stopWaiting();
                reconcilePanel();
              }, PANEL_TIMEOUT_MS);
            }
            reconcilePanel();
          }
          syncTheme();
        }

        let offMain;
        try {
          offMain = ctx.slots.subscribe('main', reconcilePanel);
        } catch {
          // The bounded retry still covers initial registration.
        }
        const offPanel = ctx.layout.panelInfo.subscribe(reconcilePanel);
        window.addEventListener('hashchange', updateTarget);
        updateTarget();

        return () => {
          target = null;
          window.removeEventListener('hashchange', updateTarget);
          offMain?.();
          offPanel();
          clearEmbed();
          syncTheme();
        };
      }, 'vythra-workbench-embed: panel selection');

      ctx.inject(['theme'], ({ theme }) => {
        let unregisterThemes = [];
        let syncing = false;

        function clearThemes() {
          for (const unregister of unregisterThemes) unregister();
          unregisterThemes = [];
        }

        syncTheme = () => {
          // Registering or removing a theme also emits theme/change.
          if (syncing) return;
          syncing = true;
          const colorScheme = target?.theme;
          try {
            if (!THEMES.includes(colorScheme)) {
              clearThemes();
              return;
            }
            if (unregisterThemes.length === 0) {
              for (const scheme of THEMES) {
                unregisterThemes.push(theme.register({
                  id: `vythra-workbench-${scheme}`,
                  colorScheme: scheme,
                  tokens: {},
                }));
              }
            }
            theme.setTheme(`vythra-workbench-${colorScheme}`);
          } finally {
            syncing = false;
          }
        };
        syncTheme();
        const offTheme = ctx.on('theme/change', () => syncTheme());
        return () => {
          offTheme();
          syncTheme = () => {};
          clearThemes();
        };
      });
    }

    return { inject: ['slots', 'layout'], apply };
  },
});
