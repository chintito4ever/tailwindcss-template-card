export interface ActionHandlerOptions {
  hasHold?: boolean;
  hasDoubleClick?: boolean;
  disabled?: boolean;
  /** Return true for a gesture that belongs to something else, e.g. an inner element with its own action. */
  ignore?: (ev: Event) => boolean;
}

type ActionType = 'tap' | 'hold' | 'double_tap';

interface ActionHandlerDetail {
  action: ActionType;
}

interface ActionHandlerState {
  timer?: number;
  dblClickTimeout?: number;
  firstClick: boolean;
  held: boolean;
  cancelled: boolean;
  ignored: boolean;
  lastTouch: number;
}

interface ActionHandlerBinding {
  options: ActionHandlerOptions;
  handlers: {
    contextMenu: (ev: Event) => void;
    touchStart: (ev: Event) => void;
    touchEnd: () => void;
    mouseDown: (ev: MouseEvent) => void;
    mouseUp: (ev: MouseEvent) => void;
    cancel: () => void;
    click: (ev: Event) => void;
    keydown: (ev: KeyboardEvent) => void;
  };
  state: ActionHandlerState;
}

const bindings = new WeakMap<HTMLElement, ActionHandlerBinding>();
const HOLD_TIME = 500;
// Browsers replay a touch as mouse events shortly afterwards; ignore those.
const EMULATED_MOUSE_WINDOW = 1000;

const fireAction = (element: HTMLElement, action: ActionType): void => {
  const event = new CustomEvent<ActionHandlerDetail>('action', {
    bubbles: true,
    composed: true,
    detail: { action },
  });
  element.dispatchEvent(event);
};

export const removeActionHandler = (element: HTMLElement): void => {
  const binding = bindings.get(element);
  if (!binding) {
    return;
  }

  const { handlers, state } = binding;
  if (state.timer) {
    clearTimeout(state.timer);
  }
  if (state.dblClickTimeout) {
    clearTimeout(state.dblClickTimeout);
  }

  element.removeEventListener('contextmenu', handlers.contextMenu);
  element.removeEventListener('touchstart', handlers.touchStart);
  element.removeEventListener('touchend', handlers.touchEnd);
  element.removeEventListener('touchcancel', handlers.cancel);
  element.removeEventListener('mousedown', handlers.mouseDown);
  element.removeEventListener('mouseup', handlers.mouseUp);
  element.removeEventListener('mouseleave', handlers.cancel);
  element.removeEventListener('click', handlers.click);
  element.removeEventListener('keydown', handlers.keydown);
  bindings.delete(element);
};

export const setActionHandler = (element: HTMLElement, options?: ActionHandlerOptions): void => {
  if (!element || !options || options.disabled) {
    if (element) {
      removeActionHandler(element);
    }
    return;
  }

  const existing = bindings.get(element);
  if (
    existing &&
    existing.options.hasHold === options.hasHold &&
    existing.options.hasDoubleClick === options.hasDoubleClick &&
    existing.options.disabled === options.disabled
  ) {
    return;
  }

  if (existing) {
    removeActionHandler(element);
  }

  const state: ActionHandlerState = {
    firstClick: false,
    held: false,
    cancelled: false,
    ignored: false,
    lastTouch: 0,
  };

  const contextMenuHandler = (ev: Event): void => {
    const e = ev || window.event;
    if (e.preventDefault) {
      e.preventDefault();
    }
    if (e.stopPropagation) {
      e.stopPropagation();
    }
    e.cancelBubble = true;
    e.returnValue = false;
  };

  const start = (ev: Event): void => {
    state.cancelled = false;
    state.held = false;
    state.ignored = options.ignore?.(ev) ?? false;

    if (options.hasHold && !state.ignored) {
      state.timer = window.setTimeout(() => {
        if (!state.cancelled) {
          state.held = true;
          fireAction(element, 'hold');
        }
      }, HOLD_TIME);
    }
  };

  const end = (): void => {
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = undefined;
    }

    if (state.cancelled || state.held || state.ignored) {
      return;
    }

    if (options.hasDoubleClick) {
      if (state.firstClick) {
        state.firstClick = false;
        if (state.dblClickTimeout) {
          clearTimeout(state.dblClickTimeout);
          state.dblClickTimeout = undefined;
        }
        fireAction(element, 'double_tap');
      } else {
        state.firstClick = true;
        state.dblClickTimeout = window.setTimeout(() => {
          state.firstClick = false;
          fireAction(element, 'tap');
        }, 250);
      }
    } else {
      fireAction(element, 'tap');
    }
  };

  const cancel = (): void => {
    state.cancelled = true;
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = undefined;
    }
  };

  // Both input types are bound: a touchscreen computer also has a mouse.
  const isEmulated = (): boolean => Date.now() - state.lastTouch < EMULATED_MOUSE_WINDOW;

  const touchStart = (ev: Event): void => {
    state.lastTouch = Date.now();
    start(ev);
  };

  const touchEnd = (): void => {
    state.lastTouch = Date.now();
    end();
  };

  const mouseDown = (ev: MouseEvent): void => {
    if (ev.button === 0 && !isEmulated()) {
      start(ev);
    }
  };

  const mouseUp = (ev: MouseEvent): void => {
    if (ev.button === 0 && !isEmulated()) {
      end();
    }
  };

  const clickHandler = (ev: Event): void => {
    if (state.held) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  };

  const keydownHandler = (ev: KeyboardEvent): void => {
    if (ev.repeat || options.ignore?.(ev)) {
      return;
    }
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      fireAction(element, 'tap');
    }
  };

  element.addEventListener('contextmenu', contextMenuHandler);
  element.addEventListener('touchstart', touchStart, { passive: true });
  element.addEventListener('touchend', touchEnd);
  element.addEventListener('touchcancel', cancel);
  element.addEventListener('mousedown', mouseDown, { passive: true });
  element.addEventListener('mouseup', mouseUp);
  element.addEventListener('mouseleave', cancel);
  element.addEventListener('click', clickHandler);
  element.addEventListener('keydown', keydownHandler);

  bindings.set(element, {
    options,
    handlers: {
      contextMenu: contextMenuHandler,
      touchStart,
      touchEnd,
      mouseDown,
      mouseUp,
      cancel,
      click: clickHandler,
      keydown: keydownHandler,
    },
    state,
  });
};
