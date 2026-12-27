export type ToastKind = 'play' | 'pause' | 'seek';

const TOAST_DURATION_MS = 2000;
const EXIT_FALLBACK_TIMEOUT_MS = 500;

let supportsDisplayTransition: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  void getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit(): boolean {
  return Boolean(window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay());
}

function supportsPopover(): boolean {
  return Object.hasOwn(HTMLElement.prototype, 'popover');
}

export function formatTimestamp(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const paddedSecs = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${paddedSecs}`;
  }
  return `${mins}:${paddedSecs}`;
}

function createIconSvg(kind: ToastKind): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.flexShrink = '0';

  const path = document.createElementNS(ns, 'path');
  path.setAttribute('fill', 'currentColor');

  if (kind === 'pause') {
    path.setAttribute('d', 'M4 3.25A.75.75 0 0 1 4.75 2.5h1.5a.75.75 0 0 1 .75.75v9.5a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1-.75-.75v-9.5Zm5 0a.75.75 0 0 1 .75-.75h1.5a.75.75 0 0 1 .75.75v9.5a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1-.75-.75v-9.5Z');
  } else if (kind === 'play') {
    path.setAttribute('d', 'M4.2 2.7a.75.75 0 0 1 .77-.03l8 4.65a.75.75 0 0 1 0 1.3l-8 4.65A.75.75 0 0 1 3.85 12.6V3.35a.75.75 0 0 1 .35-.65Z');
  } else {
    // Seek / jump forward icon
    path.setAttribute('d', 'M2.5 3.6a.65.65 0 0 1 1-.55l4.5 2.9V3.6a.65.65 0 0 1 1-.55l5 3.25a.65.65 0 0 1 0 1.1l-5 3.25a.65.65 0 0 1-1-.55V7.75l-4.5 2.9a.65.65 0 0 1-1-.55V3.6Z');
  }

  svg.appendChild(path);
  return svg;
}

const TOAST_STYLES = `
  :host {
    all: initial;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }

  .liftedsync-toast {
    position: fixed;
    inset: auto;
    margin: 0;
    z-index: 2147483647;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: min(280px, calc(100vw - 32px));
    padding: 6px 12px;
    border-radius: 9999px;
    background: rgba(15, 15, 18, 0.84);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    color: #f8fafc;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 13px;
    font-weight: 500;
    line-height: 1.3;
    letter-spacing: 0.01em;
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
    pointer-events: none;
    user-select: none;
    opacity: 0;
    transition-property: opacity, transform, display, overlay;
    transition-duration: 0.2s;
    transition-timing-function: ease-out;
    transition-behavior: allow-discrete;
  }

  @media (prefers-reduced-motion: no-preference) {
    .liftedsync-toast {
      transform: translateY(-6px) scale(0.96);
    }
  }

  .liftedsync-toast:not(:popover-open):not(.is-open) {
    display: none;
  }

  :is(.liftedsync-toast:popover-open, .liftedsync-toast.is-open):where(:not([data-closing])) {
    display: inline-flex;
    opacity: 1;

    @starting-style {
      opacity: 0;
    }

    @media (prefers-reduced-motion: no-preference) {
      transform: translateY(0) scale(1);

      @starting-style {
        transform: translateY(-6px) scale(0.96);
      }
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .liftedsync-toast {
      transition-duration: 0.1s;
    }
  }

  .liftedsync-toast-icon {
    display: inline-flex;
    align-items: center;
    color: inherit;
  }

  .liftedsync-toast-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

export interface PlayerToastManager {
  show: (player: HTMLVideoElement, text: string, kind: ToastKind) => void;
  hide: () => void;
  destroy: () => void;
}

export function createPlayerToast(): PlayerToastManager {
  let host: HTMLDivElement | null = null;
  let pill: HTMLDivElement | null = null;
  let iconWrap: HTMLSpanElement | null = null;
  let textEl: HTMLSpanElement | null = null;
  let liveRegion: HTMLDivElement | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;

  function ensureMounted(): boolean {
    const mountTarget = document.fullscreenElement || document.body;
    if (!mountTarget) return false;

    if (!host) {
      host = document.createElement('div');
      host.id = 'liftedsync-toast-host';
      host.setAttribute('role', 'region');
      host.setAttribute('aria-label', 'LiftedSync notifications');

      const shadow = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = TOAST_STYLES;

      liveRegion = document.createElement('div');
      liveRegion.className = 'sr-only';
      liveRegion.setAttribute('aria-live', 'polite');

      pill = document.createElement('div');
      pill.className = 'liftedsync-toast';
      if (supportsPopover()) {
        pill.setAttribute('popover', 'manual');
      }

      iconWrap = document.createElement('span');
      iconWrap.className = 'liftedsync-toast-icon';

      textEl = document.createElement('span');
      textEl.className = 'liftedsync-toast-text';

      pill.append(iconWrap, textEl);
      shadow.append(style, liveRegion, pill);
    }

    if (host.parentElement !== mountTarget) {
      mountTarget.appendChild(host);
    }

    return true;
  }

  function clearHideTimer() {
    if (hideTimer !== null) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  async function closePill() {
    if (!pill) return;
    const isOpen = supportsPopover()
      ? pill.matches(':popover-open')
      : pill.classList.contains('is-open');
    if (!isOpen) return;

    if (!supportsPopover() || !supportsTopLayerExit()) {
      pill.setAttribute('data-closing', '');
      const animations = pill.getAnimations({ subtree: true });
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, EXIT_FALLBACK_TIMEOUT_MS)),
        ]);
      }
      if (!pill || !pill.hasAttribute('data-closing')) return;
      pill.removeAttribute('data-closing');
    }

    if (supportsPopover()) {
      try {
        if (pill.matches(':popover-open')) {
          pill.hidePopover();
        }
      } catch {
        // Ignore if detached before hiding
      }
    } else {
      pill.classList.remove('is-open');
    }
  }

  function show(player: HTMLVideoElement, text: string, kind: ToastKind) {
    if (!ensureMounted() || !pill || !iconWrap || !textEl) return;

    const rect = player.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    clearHideTimer();
    pill.removeAttribute('data-closing');

    const top = Math.max(8, Math.min(window.innerHeight - 44, rect.top + 16));
    const right = Math.max(8, window.innerWidth - rect.right + 16);
    pill.style.top = `${top}px`;
    pill.style.right = `${right}px`;

    iconWrap.replaceChildren(createIconSvg(kind));
    textEl.textContent = text;

    const docWithAriaNotify = document as Document & { ariaNotify?: (msg: string) => void };
    if (typeof docWithAriaNotify.ariaNotify === 'function') {
      docWithAriaNotify.ariaNotify(text);
    } else if (liveRegion) {
      liveRegion.textContent = '';
      liveRegion.textContent = text;
    }

    if (supportsPopover()) {
      try {
        if (!pill.matches(':popover-open')) {
          pill.showPopover();
        }
      } catch {
        pill.classList.add('is-open');
      }
    } else {
      pill.classList.add('is-open');
    }

    hideTimer = setTimeout(() => {
      hideTimer = null;
      void closePill();
    }, TOAST_DURATION_MS);
  }

  function hide() {
    clearHideTimer();
    void closePill();
  }

  function destroy() {
    clearHideTimer();
    if (host) {
      host.remove();
      host = null;
      pill = null;
      iconWrap = null;
      textEl = null;
      liveRegion = null;
    }
  }

  return { show, hide, destroy };
}
