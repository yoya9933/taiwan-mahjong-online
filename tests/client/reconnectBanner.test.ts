import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  isAnyModalOpen,
  modalLayerStack,
  ModalLayerStack,
} from '../../src/client/components/modalLayer';
import { ReconnectBanner } from '../../src/client/components/ReconnectBanner';

describe('reconnect modal focus layering', () => {
  it('keeps the reconnect layer above the settlement modal until it is removed', () => {
    const stack = new ModalLayerStack<symbol>();
    const settlement = Symbol('settlement');
    const reconnect = Symbol('reconnect');

    stack.push(settlement);
    stack.push(reconnect);

    expect(stack.size).toBe(2);
    expect(stack.isTop(settlement)).toBe(false);
    expect(stack.isTop(reconnect)).toBe(true);

    stack.remove(reconnect);
    expect(stack.size).toBe(1);
    expect(stack.isTop(settlement)).toBe(true);

    stack.remove(settlement);
    expect(stack.size).toBe(0);
    expect(stack.isTop(settlement)).toBe(false);
  });

  it('reports whether any modal layer is currently open for table shortcut pausing', () => {
    expect(isAnyModalOpen()).toBe(false);
    const token = Symbol('reconnect');
    modalLayerStack.push(token);
    try {
      expect(isAnyModalOpen()).toBe(true);
    } finally {
      modalLayerStack.remove(token);
    }
    expect(isAnyModalOpen()).toBe(false);
  });

  it('renders reconnect as an alertdialog with a primary bordered action and leave option', () => {
    const html = renderToStaticMarkup(
      createElement(ReconnectBanner, {
        onReconnect: () => {},
        onLeave: () => {},
      }),
    );

    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="reconnect-title"');
    expect(html).toContain('aria-describedby="reconnect-description"');
    expect(html).toContain('class="modal-backdrop reconnect-backdrop"');
    expect(html).toContain('class="btn-reconnect"');
    expect(html).toContain('重新連線');
    expect(html).toContain('離開房間');
    expect(html.indexOf('btn-reconnect')).toBeLessThan(html.indexOf('reconnect-leave-btn'));
  });
});
