/**
 * Card lifecycle and action ownership tests
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { handleAction } from 'custom-card-helpers';

vi.mock('custom-card-helpers', () => ({
  handleAction: vi.fn(),
  hasAction: vi.fn((config) => config !== undefined && config.action !== 'none'),
}));

// jsdom has no constructable stylesheets
vi.mock('@twind/core', () => ({
  twind: vi.fn(() => ({})),
  cssom: vi.fn(() => ({ target: {} })),
  observe: vi.fn(() => ({})),
}));

import { TailwindTemplateCard } from '../src/tailwindcss-template-card';

const TAG = 'tailwindcss-template-card';

let live = 0;
let push: (result: string) => void = () => {};

const makeHass = () => ({
  states: {},
  services: {},
  callService: vi.fn(),
  callWS: vi.fn().mockResolvedValue(null),
  connection: {
    subscribeMessage: vi.fn(async (callback: (msg: { result: string }) => void, msg: any) => {
      live++;
      push = (result) => callback({ result });
      callback({ result: msg.template });
      return () => {
        live--;
      };
    }),
  },
});

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

const mount = async (config: Record<string, unknown>) => {
  const card = document.createElement(TAG) as any;
  card.setConfig({ type: `custom:${TAG}`, ...config });
  card.hass = makeHass();
  document.body.appendChild(card);
  await wait(20);
  return card;
};

const find = (card: any, selector: string): HTMLElement => card.shadowRoot.querySelector(selector);

const tap = (element: HTMLElement) => {
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    element.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true }));
  }
};

/** The entity and action of every handleAction call */
const calls = () =>
  vi.mocked(handleAction).mock.calls.map(([, , config, type]: any[]) => {
    return `${type} ${config[`${type}_action`]?.action} ${config.entity}`;
  });

const CONTENT =
  '<div id="bd">body</div><div id="chip" data-entity="sensor.chip">chip</div>' +
  '<div id="own" data-ha-action="more-info" data-entity="sensor.own">own</div>';

beforeAll(() => {
  Object.defineProperty(ShadowRoot.prototype, 'adoptedStyleSheets', {
    configurable: true,
    get() {
      return this._sheets ?? [];
    },
    set(value) {
      this._sheets = value;
    },
  });
  if (!customElements.get(TAG)) {
    customElements.define(TAG, TailwindTemplateCard);
  }
});

beforeEach(() => {
  live = 0;
  vi.mocked(handleAction).mockClear();
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('one gesture, one action', () => {
  const config = { entity: 'sensor.card', tap_action: { action: 'more-info' }, content: CONTENT };

  it.each([
    ['#bd', 'tap more-info sensor.card'],
    ['#chip', 'tap more-info sensor.chip'],
    ['#own', 'tap more-info sensor.own'],
  ])('tap on %s', async (selector, expected) => {
    const card = await mount(config);
    tap(find(card, selector));
    expect(calls()).toEqual([expected]);
  });

  it.each(['#bd', '#chip'])('hold on %s', async (selector) => {
    const card = await mount({ ...config, hold_action: { action: 'toggle' } });
    const element = find(card, selector);
    const fire = (type: string) =>
      element.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true }));
    fire('pointerdown');
    fire('mousedown');
    await wait(600);
    fire('pointerup');
    fire('mouseup');
    fire('click');
    expect(calls()).toHaveLength(1);
    expect(calls()[0]).toContain('hold toggle');
  });

  it.each(['#bd', '#chip'])('double tap on %s', async (selector) => {
    const card = await mount({ ...config, double_tap_action: { action: 'toggle' } });
    tap(find(card, selector));
    tap(find(card, selector));
    await wait(350);
    expect(calls()).toHaveLength(1);
    expect(calls()[0]).toContain('double_tap toggle');
  });

  it('Enter on an inner element', async () => {
    const card = await mount(config);
    find(card, '#chip').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true })
    );
    expect(calls()).toEqual(['tap more-info sensor.chip']);
  });

  it('uses the card entity when the element has none', async () => {
    const card = await mount({
      entity: 'light.card',
      content: '<button id="b" data-ha-action="toggle">t</button>',
    });
    tap(find(card, '#b'));
    expect(calls()).toEqual(['tap toggle light.card']);
  });
});

describe('detach and re-attach', () => {
  it('keeps one subscription while attached and none while detached', async () => {
    const card = await mount({ tap_action: { action: 'more-info' }, content: CONTENT });
    expect(live).toBe(1);

    for (let i = 0; i < 3; i++) {
      card.remove();
      card.hass = makeHass(); // a parent may still update a detached card
      await wait(20);
      expect(live).toBe(0);

      document.body.appendChild(card);
      await wait(20);
      expect(live).toBe(1);
    }
    expect(card.shadowRoot.adoptedStyleSheets).toHaveLength(1);
  });

  it('updates content and handles inner taps afterwards', async () => {
    const card = await mount({ tap_action: { action: 'more-info' }, content: CONTENT });
    card.remove();
    document.body.appendChild(card);
    await wait(20);

    tap(find(card, '#chip'));
    expect(calls()).toEqual(['tap more-info sensor.chip']);

    push('<div id="new">updated</div>');
    await wait(20);
    expect(find(card, '#new')).not.toBeNull();
  });

  it('survives an immediate move without leaking a subscription', async () => {
    const card = await mount({ content: CONTENT });
    card.remove();
    document.body.appendChild(card);
    card.remove();
    await wait(20);
    expect(live).toBe(0);
  });

  it('does not bind legacy actions twice', async () => {
    const card = await mount({
      content: CONTENT,
      actions: [{ selector: '#bd', type: 'click', call: 'window.__legacy++' }],
    });
    (window as any).__legacy = 0;
    card.remove();
    document.body.appendChild(card);
    await wait(20);
    find(card, '#bd').click();
    expect((window as any).__legacy).toBe(1);
  });
});
